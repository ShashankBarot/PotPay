// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {RentPot} from "./RentPot.sol";

/// @notice Deposit escrow skeleton. Function bodies are intentionally unimplemented.
contract DepositEscrow is ReentrancyGuard {
    enum Status { Held, Proposed, Disputed, Settled }

    RentPot public immutable rentPot;
    IERC20 public immutable token;
    address public immutable landlord;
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
    mapping(address tenant => uint256 amount) public refundEntitlement;
    mapping(address tenant => bool claimed) public refundClaimed;

    error Unauthorized();
    error InvalidAmount();
    error InvalidStatus();
    error ClaimWindowExpired();
    error DisputeWindowActive();
    error DisputeWindowExpired();
    error MediatorTimeoutNotReached();
    error MediatorTimeoutExpired();
    error NotMember();
    error AlreadyDeposited();
    error RefundAlreadyClaimed();

    event DepositMade(address indexed tenant, uint256 amount);
    event DeductionProposed(address indexed landlord, uint256 amount, bytes32 reasonHash, uint256 proposedAt);
    event Disputed(address indexed tenant, uint256 disputedAt);
    event Finalized(uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event Resolved(address indexed mediator, uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event TimeoutRefunded(uint256 totalRefundEntitlement);
    event FullRefundSettled(address indexed triggeredBy, uint256 totalRefundEntitlement);
    event RefundClaimed(address indexed tenant, uint256 amount);

    constructor(address rentPot_) {
        RentPot pot = RentPot(rentPot_);
        rentPot = pot;
        token = pot.token();
        landlord = pot.landlord();
        leaseEnd = pot.firstDue() + pot.cycles() * pot.period();
    }

    /// @dev Deposits the caller's exact pro-rata share. The creator (RentPot member #1)
    /// receives the division remainder. Members and config are read from rentPot.
    function deposit() external nonReentrant {}
    function proposeDeduction(uint256 amount, bytes32 deductionReasonHash) external {}
    /// @dev Anyone who is a tenant may trigger full-refund settlement if no deduction was proposed in time.
    function claimFullRefund() external nonReentrant {}
    function dispute() external {}
    /// @dev Set Settled once, record each tenant's entitlement, and make one landlord payment;
    /// tenants claim separately through claimRefund().
    function finalize() external nonReentrant {}
    /// @dev Set Settled once, record each tenant's entitlement, and make one landlord payment.
    /// Resolve strictly before disputedAt + mediatorTimeout. At exact equality neither
    /// resolve nor timeout refund is available; timeout refund is strictly after the deadline.
    function resolve(uint256 amountToLandlord_) external nonReentrant {}
    /// @dev After the mediator timeout, set Settled once, record full-refund entitlements,
    /// and make one zero-value landlord settlement.
    function claimTimeoutRefund() external nonReentrant {}
    /// @dev Each tenant claims once. Refund division floors per non-creator tenant;
    /// any rounding remainder is assigned to the RentPot creator (member #1).
    function claimRefund() external nonReentrant {}
}
