// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {RentPot} from "./RentPot.sol";

/// @notice Holds refundable move-out deposits and supports tenant pull refunds.
contract DepositEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status { Held, Proposed, Disputed, Settled }

    RentPot public immutable rentPot;
    IERC20 public immutable token;
    uint256 public immutable leaseEnd;
    uint256 public proposedAmount;
    uint256 public proposedAt;
    uint256 public disputedAt;
    bytes32 public reasonHash;
    uint256 public amountToLandlord;
    uint256 public totalDeposited;
    uint256 public totalRefundEntitlement;
    Status public status;

    mapping(address tenant => uint256 amount) public deposited;
    mapping(address tenant => bool depositedOnce) public hasDeposited;
    mapping(address tenant => uint256 amount) public refundEntitlement;
    mapping(address tenant => bool claimed) public refundClaimed;

    error Unauthorized();
    error InvalidAmount();
    error InvalidStatus();
    error InvalidRentPot();
    error ClaimWindowExpired();
    error ClaimWindowActive();
    error LeaseNotEnded();
    error DisputeWindowActive();
    error DisputeWindowExpired();
    error MediatorTimeoutNotReached();
    error MediatorTimeoutExpired();
    error NotMember();
    error AlreadyDeposited();
    error RefundAlreadyClaimed();
    error DepositWindowClosed();
    error IncompleteTenantDeposits();

    event DepositMade(address indexed tenant, uint256 amount);
    event DeductionProposed(address indexed landlord, uint256 amount, bytes32 reasonHash, uint256 proposedAt);
    event Disputed(address indexed tenant, uint256 disputedAt);
    event Finalized(uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event Resolved(address indexed mediator, uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event TimeoutRefunded(uint256 totalRefundEntitlement);
    event FullRefundSettled(address indexed triggeredBy, uint256 totalRefundEntitlement);
    event RefundClaimed(address indexed tenant, uint256 amount);

    constructor(address rentPot_) {
        if (rentPot_ == address(0)) revert InvalidRentPot();
        RentPot pot = RentPot(rentPot_);
        rentPot = pot;
        token = pot.token();
        leaseEnd = pot.firstDue() + pot.cycles() * pot.period();
    }

    /// @dev Deposits the caller's exact share through leaseEnd, inclusive.
    function deposit() external nonReentrant {
        if (!rentPot.isMember(msg.sender)) revert NotMember();
        if (block.timestamp > leaseEnd) revert DepositWindowClosed();
        if (hasDeposited[msg.sender]) revert AlreadyDeposited();

        uint256 amount = rentPot.shareOf(msg.sender, rentPot.depositAmount());
        hasDeposited[msg.sender] = true;
        deposited[msg.sender] = amount;
        totalDeposited += amount;
        if (amount > 0) token.safeTransferFrom(msg.sender, address(this), amount);
        emit DepositMade(msg.sender, amount);
    }

    /// @dev Only the current landlord may propose within the proposal window after leaseEnd.
    function proposeDeduction(uint256 amount, bytes32 deductionReasonHash) external {
        if (msg.sender != rentPot.landlord()) revert Unauthorized();
        if (status != Status.Held) revert InvalidStatus();
        if (block.timestamp <= leaseEnd) revert LeaseNotEnded();
        if (block.timestamp > leaseEnd + rentPot.claimWindow()) revert ClaimWindowExpired();
        if (!_allDepositsComplete()) revert IncompleteTenantDeposits();
        if (amount > totalDeposited) revert InvalidAmount();

        proposedAmount = amount;
        proposedAt = block.timestamp;
        reasonHash = deductionReasonHash;
        status = Status.Proposed;
        emit DeductionProposed(msg.sender, amount, deductionReasonHash, block.timestamp);
    }

    /// @dev A tenant triggers full refunds after the proposal window if no deduction was proposed.
    function claimFullRefund() external nonReentrant {
        if (!rentPot.isMember(msg.sender)) revert NotMember();
        if (status != Status.Held) revert InvalidStatus();
        if (block.timestamp <= leaseEnd + rentPot.claimWindow()) revert ClaimWindowActive();

        _settleFullRefund();
        emit FullRefundSettled(msg.sender, totalRefundEntitlement);
    }

    /// @dev A tenant may dispute through proposedAt + disputeWindow, inclusive.
    function dispute() external {
        if (!rentPot.isMember(msg.sender)) revert NotMember();
        if (status != Status.Proposed) revert InvalidStatus();
        if (block.timestamp > proposedAt + rentPot.disputeWindow()) revert DisputeWindowExpired();

        disputedAt = block.timestamp;
        status = Status.Disputed;
        emit Disputed(msg.sender, disputedAt);
    }

    /// @dev Finalizes a proposal only after the full dispute window has elapsed.
    function finalize() external nonReentrant {
        if (status != Status.Proposed) revert InvalidStatus();
        if (block.timestamp <= proposedAt + rentPot.disputeWindow()) revert DisputeWindowActive();

        uint256 landlordAmount = proposedAmount;
        _settleDeduction(landlordAmount);
        address landlord = rentPot.landlord();
        if (landlordAmount > 0) token.safeTransfer(landlord, landlordAmount);
        emit Finalized(landlordAmount, totalRefundEntitlement);
    }

    /// @dev Mediator resolves strictly before disputedAt + mediatorTimeout.
    function resolve(uint256 amountToLandlord_) external nonReentrant {
        if (msg.sender != rentPot.mediator()) revert Unauthorized();
        if (status != Status.Disputed) revert InvalidStatus();
        if (block.timestamp >= disputedAt + rentPot.mediatorTimeout()) revert MediatorTimeoutExpired();
        if (amountToLandlord_ > totalDeposited) revert InvalidAmount();

        _settleDeduction(amountToLandlord_);
        address landlord = rentPot.landlord();
        if (amountToLandlord_ > 0) token.safeTransfer(landlord, amountToLandlord_);
        emit Resolved(msg.sender, amountToLandlord_, totalRefundEntitlement);
    }

    /// @dev Anyone may settle to full refunds at or after the mediator timeout.
    function claimTimeoutRefund() external nonReentrant {
        if (status != Status.Disputed) revert InvalidStatus();
        if (block.timestamp < disputedAt + rentPot.mediatorTimeout()) revert MediatorTimeoutNotReached();

        _settleFullRefund();
        emit TimeoutRefunded(totalRefundEntitlement);
    }

    /// @dev A tenant pulls the entitlement recorded at settlement once.
    function claimRefund() external nonReentrant {
        if (!rentPot.isMember(msg.sender)) revert NotMember();
        if (status != Status.Settled) revert InvalidStatus();
        if (refundClaimed[msg.sender]) revert RefundAlreadyClaimed();

        uint256 amount = refundEntitlement[msg.sender];
        refundClaimed[msg.sender] = true;
        if (amount > 0) token.safeTransfer(msg.sender, amount);
        emit RefundClaimed(msg.sender, amount);
    }

    function _allDepositsComplete() private view returns (bool) {
        uint256 count = rentPot.memberCount();
        if (count != rentPot.memberTarget() || totalDeposited != rentPot.depositAmount()) return false;
        for (uint256 i; i < count; ++i) {
            address tenant = rentPot.members(i);
            if (!hasDeposited[tenant] || deposited[tenant] != rentPot.shareOf(tenant, rentPot.depositAmount())) {
                return false;
            }
        }
        return true;
    }

    function _settleDeduction(uint256 landlordAmount) private {
        status = Status.Settled;
        amountToLandlord = landlordAmount;
        uint256 refundTotal = totalDeposited - landlordAmount;
        uint256 count = rentPot.memberCount();
        uint256 assigned;
        address creator = rentPot.members(0);

        for (uint256 i = 1; i < count; ++i) {
            address tenant = rentPot.members(i);
            uint256 entitlement;
            if (totalDeposited > 0) entitlement = refundTotal * deposited[tenant] / totalDeposited;
            refundEntitlement[tenant] = entitlement;
            assigned += entitlement;
        }
        refundEntitlement[creator] = refundTotal - assigned;
        totalRefundEntitlement = refundTotal;
    }

    function _settleFullRefund() private {
        status = Status.Settled;
        amountToLandlord = 0;
        uint256 count = rentPot.memberCount();
        uint256 refundTotal;
        for (uint256 i; i < count; ++i) {
            address tenant = rentPot.members(i);
            uint256 amount = deposited[tenant];
            refundEntitlement[tenant] = amount;
            refundTotal += amount;
        }
        totalRefundEntitlement = refundTotal;
    }
}
