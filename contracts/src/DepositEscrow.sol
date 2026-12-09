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
        RentPot pot = RentPot(rentPot_);
        rentPot = pot;
        token = pot.token();
        leaseEnd = pot.firstDue() + pot.cycles() * pot.period();
    }

    /// @dev Deposits the caller's exact pro-rata share. The creator (RentPot member #1)
    /// receives the division remainder. Deposit is open through leaseEnd; members and
    /// config are read from rentPot. Query rentPot.landlord() when the landlord is needed.
    function deposit() external nonReentrant {}
    /// @dev Only available if every tenant deposited the exact share by leaseEnd;
    /// otherwise no deduction may be proposed and the full-refund path applies.
    function proposeDeduction(uint256 amount, bytes32 deductionReasonHash) external {}
    /// @dev A tenant triggers full-refund settlement after leaseEnd + claimWindow if
    /// no deduction was proposed, or tenant deposits were incomplete at leaseEnd.
    function claimFullRefund() external nonReentrant {}
    function dispute() external {}
    /// @dev Set Settled once, record each tenant's entitlement, and make one landlord payment;
    /// tenants claim separately through claimRefund().
    function finalize() external nonReentrant {}
    /// @dev Set Settled once, record each tenant's entitlement, and make one landlord payment.
    /// Resolve strictly before disputedAt + mediatorTimeout; timeout refund is available
    /// at or after that timestamp.
    function resolve(uint256 amountToLandlord_) external nonReentrant {}
    /// @dev At or after the mediator timeout, set Settled once, record full-refund
    /// entitlements, and make one zero-value landlord settlement.
    function claimTimeoutRefund() external nonReentrant {}
    /// @dev The tenant pulls their recorded refund entitlement once. Refund division
    /// floors per non-creator tenant; any rounding remainder goes to the creator (member #1).
    function claimRefund() external nonReentrant {}
}
