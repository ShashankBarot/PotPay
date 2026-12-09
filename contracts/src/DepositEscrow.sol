// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Deposit escrow skeleton. Function bodies are intentionally unimplemented.
contract DepositEscrow is ReentrancyGuard {
    enum Status { Held, Proposed, Disputed, Settled }

    IERC20 public token;
    address public landlord;
    address public mediator;
    uint256 public depositAmount;
    uint256 public claimWindow;
    uint256 public disputeWindow;
    uint256 public mediatorTimeout;
    uint256 public leaseEnd;
    uint256 public proposedAmount;
    uint256 public proposedAt;
    uint256 public disputedAt;
    bytes32 public reasonHash;
    Status public status;

    address[] public tenants;
    mapping(address tenant => uint256 amount) public deposited;

    error Unauthorized();
    error InvalidAmount();
    error InvalidStatus();
    error ClaimWindowExpired();
    error DisputeWindowActive();
    error DisputeWindowExpired();
    error MediatorTimeoutNotReached();
    error MediatorTimeoutExpired();

    event DepositMade(address indexed tenant, uint256 amount);
    event DeductionProposed(uint256 amount, bytes32 reasonHash);
    event Disputed(address indexed tenant, uint256 disputedAt);
    event Resolved(uint256 amountToLandlord);
    event Finalized(uint256 amountToLandlord, uint256 refundedToTenants);
    event FullRefundClaimed(uint256 refundedAmount);

    constructor() {}

    function deposit(uint256 amount) external nonReentrant {}
    function proposeDeduction(uint256 amount, bytes32 deductionReasonHash) external {}
    function claimFullRefund() external nonReentrant {}
    function dispute() external {}
    function finalize() external nonReentrant {}
    function resolve(uint256 amountToLandlord) external nonReentrant {}
    function claimTimeoutRefund() external nonReentrant {}
}
