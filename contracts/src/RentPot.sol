// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Rent funding pot. Function bodies are intentionally unimplemented.
/// @dev Accounting invariant: token balance equals the sum of
/// cycleTotal[k] - cycleRefundedTotal[k] for every non-Released cycle;
/// Released cycles are excluded because their funds were paid to the landlord.
contract RentPot is ReentrancyGuard {
    using SafeERC20 for IERC20;
    enum PotStatus { Draft, Active, Completed }
    enum CycleStatus { Open, Released, Failed }

    /// @dev Stable UI action codes: 0 None, 1 JoinPot, 2 ClaimLandlord,
    /// 3 Contribute, 4 Withdraw, 5 TriggerRelease, 6 ClaimRefund, 7 Wait.
    enum NextAction { None, JoinPot, ClaimLandlord, Contribute, Withdraw, TriggerRelease, ClaimRefund, Wait }

    struct RentParams {
        address token;
        uint256 rentAmount;
        uint256 cycles;
        uint256 period;
        uint256 firstDue;
        uint256 grace;
        uint256 cancelWindow;
        uint256 refundAfter;
        uint256 memberTarget;
        bytes32 joinCodeHash;
        bytes32 landlordCodeHash;
        bytes32 landlordNameHash;
        uint256 depositAmount;
        address mediator;
        uint256 claimWindow;
        uint256 disputeWindow;
        uint256 mediatorTimeout;
    }

    IERC20 public token;
    uint256 public rentAmount;
    uint256 public cycles;
    uint256 public period;
    uint256 public firstDue;
    uint256 public grace;
    uint256 public cancelWindow;
    uint256 public refundAfter;
    uint256 public memberTarget;
    bytes32 public joinCodeHash;
    bytes32 public landlordCodeHash;
    bytes32 public landlordNameHash;
    address public landlord;
    uint256 public depositAmount;
    address public mediator;
    uint256 public claimWindow;
    uint256 public disputeWindow;
    uint256 public mediatorTimeout;
    PotStatus public potStatus;
    uint256 public memberCount;
    uint256 public settledCycles;
    uint256 public receiptCount;

    address[] public members;
    mapping(address member => bool joined) public isMember;
    mapping(address member => uint256 memberIndexPlusOne) public memberIndex;
    mapping(uint256 cycle => mapping(address member => uint256 amount)) public contributed;
    mapping(uint256 cycle => uint256 amount) public cycleTotal;
    /// @dev Cumulative pull refunds claimed for cycle k; fully refunded when equal to cycleTotal[k].
    mapping(uint256 cycle => uint256 amount) public cycleRefundedTotal;
    mapping(uint256 cycle => mapping(address member => uint256 amount)) public refunded;
    mapping(uint256 cycle => CycleStatus status) public cycleStatus;
    mapping(uint256 cycle => uint256 timestamp) public fundedAt;

    error InvalidCreator();
    error InvalidToken();
    error InvalidMemberTarget();
    error MissingJoinCodeHash();
    error MissingLandlordCodeHash();
    error InvalidRentAmount();
    error InvalidCycleCount();
    error InvalidPeriod();
    error InvalidFirstDue();
    error InvalidRefundGrace();
    error InvalidCancelWindow();
    error InvalidMediator();
    error MediatorIsCreator();
    error InvalidClaimWindow();
    error InvalidDisputeWindow();
    error InvalidMediatorTimeout();
    error MediatorCannotClaim();
    error Unauthorized();
    error InvalidInviteCode();
    error InviteAlreadyUsed();
    error NotMember();
    error MemberAlreadyJoined();
    error MemberLimitReached();
    error LandlordIsMember();
    error LandlordAlreadyClaimed();
    error PotNotActive();
    error PotNotDraft();
    error InvalidCycle();
    error WrongCycle();
    error InvalidAmount();
    error ShareExceeded();
    error NothingToWithdraw();
    error WithdrawalWindowClosed();
    error CycleNotDue();
    error CycleNotFunded();
    error CycleFullyFunded();
    error CycleAlreadySettled();
    error RefundNotReady();
    error CycleNotFailed();
    error NothingToRefund();
    error RefundAlreadyClaimed();
    error CycleExpired();

    event MemberJoined(address indexed member, uint256 memberIndex);
    event LandlordClaimed(address indexed landlord);
    event PotActivated(uint256 memberCount, address indexed landlord);
    event Contributed(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal);
    event Withdrawn(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal);
    event RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late);
    event CycleFailed(uint256 indexed cycle, uint256 cycleTotal);
    event Refunded(uint256 indexed cycle, address indexed member, uint256 amount);
    event PotCompleted();

    constructor(address creator, RentParams memory params) {
        if (creator == address(0)) revert InvalidCreator();
        if (params.token == address(0)) revert InvalidToken();
        if (params.memberTarget < 2) revert InvalidMemberTarget();
        if (params.joinCodeHash == bytes32(0)) revert MissingJoinCodeHash();
        if (params.landlordCodeHash == bytes32(0)) revert MissingLandlordCodeHash();
        if (params.rentAmount == 0) revert InvalidRentAmount();
        if (params.cycles < 1) revert InvalidCycleCount();
        if (params.period == 0) revert InvalidPeriod();
        if (params.firstDue <= block.timestamp) revert InvalidFirstDue();
        if (params.refundAfter <= params.grace) revert InvalidRefundGrace();
        if (params.cancelWindow >= params.period) revert InvalidCancelWindow();
        if (params.mediator == address(0)) revert InvalidMediator();
        if (params.mediator == creator) revert MediatorIsCreator();
        if (params.claimWindow == 0) revert InvalidClaimWindow();
        if (params.disputeWindow == 0) revert InvalidDisputeWindow();
        if (params.mediatorTimeout == 0) revert InvalidMediatorTimeout();

        token = IERC20(params.token);
        rentAmount = params.rentAmount;
        cycles = params.cycles;
        period = params.period;
        firstDue = params.firstDue;
        grace = params.grace;
        cancelWindow = params.cancelWindow;
        refundAfter = params.refundAfter;
        memberTarget = params.memberTarget;
        joinCodeHash = params.joinCodeHash;
        landlordCodeHash = params.landlordCodeHash;
        landlordNameHash = params.landlordNameHash;
        depositAmount = params.depositAmount;
        mediator = params.mediator;
        claimWindow = params.claimWindow;
        disputeWindow = params.disputeWindow;
        mediatorTimeout = params.mediatorTimeout;

        members.push(creator);
        isMember[creator] = true;
        memberIndex[creator] = 1;
        memberCount = 1;
        emit MemberJoined(creator, 1);
    }

    function join(bytes32 code) external {
        if (potStatus != PotStatus.Draft) revert PotNotDraft();
        if (msg.sender == mediator) revert MediatorCannotClaim();
        if (keccak256(abi.encodePacked(code)) != joinCodeHash) revert InvalidInviteCode();
        if (isMember[msg.sender]) revert MemberAlreadyJoined();
        if (msg.sender == landlord) revert LandlordIsMember();
        if (memberCount >= memberTarget) revert MemberLimitReached();

        members.push(msg.sender);
        isMember[msg.sender] = true;
        memberIndex[msg.sender] = memberCount + 1;
        memberCount += 1;
        emit MemberJoined(msg.sender, memberCount);

        if (memberCount == memberTarget && landlord != address(0)) {
            potStatus = PotStatus.Active;
            emit PotActivated(memberCount, landlord);
        }
    }
    function claimLandlord(bytes32 code) external {
        if (potStatus != PotStatus.Draft) revert PotNotDraft();
        if (msg.sender == mediator) revert MediatorCannotClaim();
        if (landlord != address(0)) revert LandlordAlreadyClaimed();
        if (keccak256(abi.encodePacked(code)) != landlordCodeHash) revert InvalidInviteCode();
        if (isMember[msg.sender]) revert LandlordIsMember();

        landlord = msg.sender;
        emit LandlordClaimed(msg.sender);

        if (memberCount == memberTarget) {
            potStatus = PotStatus.Active;
            emit PotActivated(memberCount, landlord);
        }
    }

    function shareOf(address account, uint256 total) public view returns (uint256) {
        if (!isMember[account]) revert NotMember();
        uint256 share = total / memberTarget;
        if (memberIndex[account] == 1) share += total % memberTarget;
        return share;
    }

    /// @dev Revert with CycleExpired when block.timestamp > dueDate + refundAfter.
    function contribute(uint256 amount) external nonReentrant {
        if (!isMember[msg.sender]) revert NotMember();
        if (potStatus != PotStatus.Active) revert PotNotActive();
        if (amount == 0) revert InvalidAmount();

        uint256 cycle = settledCycles;
        if (cycle >= cycles || cycleStatus[cycle] != CycleStatus.Open) revert WrongCycle();
        uint256 dueDate = firstDue + cycle * period;
        if (block.timestamp > dueDate + refundAfter) revert CycleExpired();

        uint256 share = shareOf(msg.sender, rentAmount);
        uint256 alreadyContributed = contributed[cycle][msg.sender];
        if (amount > share - alreadyContributed) revert ShareExceeded();

        contributed[cycle][msg.sender] = alreadyContributed + amount;
        cycleTotal[cycle] += amount;
        if (cycleTotal[cycle] == rentAmount) fundedAt[cycle] = block.timestamp;

        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Contributed(cycle, msg.sender, amount, cycleTotal[cycle]);
    }
    function withdraw(uint256 amount) external nonReentrant {
        if (!isMember[msg.sender]) revert NotMember();
        if (potStatus != PotStatus.Active) revert PotNotActive();
        if (amount == 0) revert InvalidAmount();

        uint256 cycle = settledCycles;
        if (cycle >= cycles || cycleStatus[cycle] != CycleStatus.Open) revert WrongCycle();
        uint256 dueDate = firstDue + cycle * period;
        uint256 withdrawalDeadline = dueDate - cancelWindow;
        if (block.timestamp >= withdrawalDeadline) revert WithdrawalWindowClosed();

        uint256 memberContribution = contributed[cycle][msg.sender];
        if (amount > memberContribution) revert NothingToWithdraw();

        contributed[cycle][msg.sender] = memberContribution - amount;
        cycleTotal[cycle] -= amount;
        if (cycleTotal[cycle] < rentAmount) fundedAt[cycle] = 0;

        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(cycle, msg.sender, amount, cycleTotal[cycle]);
    }
    function release(uint256 cycle) external nonReentrant {
        if (cycle >= cycles) revert InvalidCycle();
        if (cycleStatus[cycle] != CycleStatus.Open) revert CycleAlreadySettled();
        if (cycle != settledCycles) revert WrongCycle();

        uint256 dueDate = firstDue + cycle * period;
        if (block.timestamp < dueDate) revert CycleNotDue();
        if (cycleTotal[cycle] != rentAmount) revert CycleNotFunded();

        cycleStatus[cycle] = CycleStatus.Released;
        settledCycles += 1;
        uint256 receiptId = ++receiptCount;
        bool completed = settledCycles == cycles;
        if (completed) potStatus = PotStatus.Completed;

        uint256 fundedTimestamp = fundedAt[cycle];
        bool late = fundedTimestamp > dueDate + grace;
        token.safeTransfer(landlord, rentAmount);

        emit RentReleased(receiptId, cycle, landlord, rentAmount, fundedTimestamp, late);
        if (completed) emit PotCompleted();
    }
    function markFailed(uint256 cycle) external {
        if (cycle >= cycles) revert InvalidCycle();
        if (cycleStatus[cycle] != CycleStatus.Open) revert CycleAlreadySettled();
        if (cycle != settledCycles) revert WrongCycle();

        uint256 dueDate = firstDue + cycle * period;
        if (block.timestamp <= dueDate + refundAfter) revert RefundNotReady();
        if (cycleTotal[cycle] >= rentAmount) revert CycleFullyFunded();

        cycleStatus[cycle] = CycleStatus.Failed;
        settledCycles += 1;
        bool completed = settledCycles == cycles;
        if (completed) potStatus = PotStatus.Completed;

        emit CycleFailed(cycle, cycleTotal[cycle]);
        if (completed) emit PotCompleted();
    }
    function claimRefund(uint256 cycle) external nonReentrant {
        if (cycle >= cycles) revert InvalidCycle();
        if (cycleStatus[cycle] != CycleStatus.Failed) revert CycleNotFailed();

        uint256 amount = contributed[cycle][msg.sender];
        if (amount == 0) revert NothingToRefund();

        contributed[cycle][msg.sender] = 0;
        refunded[cycle][msg.sender] += amount;
        cycleRefundedTotal[cycle] += amount;
        token.safeTransfer(msg.sender, amount);
        emit Refunded(cycle, msg.sender, amount);
    }

    function cycleInfo(uint256 cycle)
        external
        view
        returns (uint256 dueDate, uint256 total, uint256 fundedTimestamp, CycleStatus status)
    {
        if (cycle >= cycles) revert InvalidCycle();
        dueDate = firstDue + cycle * period;
        total = cycleTotal[cycle];
        fundedTimestamp = fundedAt[cycle];
        status = cycleStatus[cycle];
    }

    function memberStatus(address account)
        external
        view
        returns (bool joined, uint256 share, uint256 currentContribution, uint256 cycleIndex)
    {
        joined = isMember[account];
        if (joined) share = shareOf(account, rentAmount);
        cycleIndex = settledCycles;
        if (cycleIndex < cycles) currentContribution = contributed[cycleIndex][account];
    }

    function currentCycle() external view returns (uint256 cycle) {
        return settledCycles;
    }

    function nextActionFor(address account) external view returns (NextAction action) {
        bool joined = isMember[account];
        if (!joined && potStatus == PotStatus.Draft) {
            if (memberCount < memberTarget) return NextAction.JoinPot;
            if (landlord == address(0)) return NextAction.ClaimLandlord;
            return NextAction.Wait;
        }

        if (joined && potStatus == PotStatus.Active && settledCycles < cycles) {
            uint256 cycle = settledCycles;
            if (cycleStatus[cycle] == CycleStatus.Open) {
                uint256 share = shareOf(account, rentAmount);
                uint256 memberContribution = contributed[cycle][account];
                uint256 dueDate = firstDue + cycle * period;
                if (memberContribution < share && block.timestamp <= dueDate + refundAfter) {
                    return NextAction.Contribute;
                }
                if (cycleTotal[cycle] == rentAmount && block.timestamp >= dueDate) {
                    return NextAction.TriggerRelease;
                }
                if (memberContribution > 0 && block.timestamp < dueDate - cancelWindow) {
                    return NextAction.Withdraw;
                }
            }
        } else if (settledCycles < cycles) {
            uint256 cycle = settledCycles;
            if (cycleStatus[cycle] == CycleStatus.Open) {
                uint256 dueDate = firstDue + cycle * period;
                if (cycleTotal[cycle] == rentAmount && block.timestamp >= dueDate) {
                    return NextAction.TriggerRelease;
                }
            }
        }

        for (uint256 cycleIndex; cycleIndex < cycles; ++cycleIndex) {
            if (cycleStatus[cycleIndex] == CycleStatus.Failed && contributed[cycleIndex][account] > 0) {
                return NextAction.ClaimRefund;
            }
        }

        if (potStatus == PotStatus.Completed) return NextAction.None;
        return NextAction.Wait;
    }
}
