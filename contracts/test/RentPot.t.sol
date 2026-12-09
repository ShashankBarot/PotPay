// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "../src/RentPot.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface Vm {
    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function warp(uint256 timestamp) external;
    function prank(address sender) external;
    function expectRevert(bytes4 revertData) external;
    function expectEmit(bool checkTopic1, bool checkTopic2, bool checkTopic3, bool checkData, address emitter) external;
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory entries);
}

contract RentPotTestToken is ERC20 {
    constructor() ERC20("Test USD Coin", "tUSDC") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract ReentrantRefundToken is ERC20 {
    address public callbackTarget;
    bool public callbackBlocked;

    constructor() ERC20("Reentrant Test Token", "rTEST") {}

    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function setCallbackTarget(address target) external { callbackTarget = target; }

    function transfer(address to, uint256 amount) public override returns (bool) {
        bool success = super.transfer(to, amount);
        if (callbackTarget != address(0)) {
            try RentPot(callbackTarget).claimRefund(0) { } catch { callbackBlocked = true; }
        }
        return success;
    }
}

contract RentPotJoinTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address private constant CREATOR = address(0xA11CE);
    address private constant ROOMMATE_ONE = address(0xB0B);
    address private constant ROOMMATE_TWO = address(0xB0C);
    address private constant ROOMMATE_THREE = address(0xB0D);
    address private constant LANDLORD = address(0xD00D);
    address private constant OTHER_LANDLORD = address(0xD00E);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    event MemberJoined(address indexed member, uint256 memberIndex);
    event LandlordClaimed(address indexed landlord);
    event PotActivated(uint256 memberCount, address indexed landlord);
    event Contributed(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal);
    event Withdrawn(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal);
    event RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late);
    event CycleFailed(uint256 indexed cycle, uint256 cycleTotal);
    event Refunded(uint256 indexed cycle, address indexed member, uint256 amount);
    event PotCompleted();

    RentPot private pot;
    RentPotTestToken private token;
    uint256 private creatorJoinedEventCount;
    bool private creatorJoinedEventFieldsCorrect;

    function setUp() public {
        vm.warp(1_800_000_000);
        RentPot.RentParams memory params;
        token = new RentPotTestToken();
        params.token = address(token);
        params.rentAmount = 10_000_000;
        params.cycles = 3;
        params.period = 30 days;
        params.firstDue = block.timestamp + 7 days;
        params.grace = 1 days;
        params.cancelWindow = 1 days;
        params.refundAfter = 7 days;
        params.memberTarget = 3;
        params.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        params.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        params.depositAmount = 5_000_000;
        params.mediator = address(0xCAFE);
        params.claimWindow = 30 days;
        params.disputeWindow = 7 days;
        params.mediatorTimeout = 14 days;

        vm.recordLogs();
        pot = new RentPot(CREATOR, params);
        Vm.Log[] memory constructorLogs = vm.getRecordedLogs();
        bytes32 memberJoinedTopic = keccak256("MemberJoined(address,uint256)");
        for (uint256 i; i < constructorLogs.length; ++i) {
            Vm.Log memory entry = constructorLogs[i];
            if (entry.emitter == address(pot) && entry.topics.length == 2 && entry.topics[0] == memberJoinedTopic) {
                creatorJoinedEventCount += 1;
                creatorJoinedEventFieldsCorrect = entry.topics[1] == bytes32(uint256(uint160(CREATOR)))
                    && abi.decode(entry.data, (uint256)) == 1;
            }
        }
    }

    function testCreatorIsAutomaticallyMemberOne() public view {
        require(pot.memberCount() == 1, "creator count");
        require(pot.memberTarget() == 3, "member target");
        require(pot.members(0) == CREATOR, "creator index");
        require(pot.isMember(CREATOR), "creator membership");
        require(pot.memberIndex(CREATOR) == 1, "creator member index");
    }

    function testConstructorEmitsMemberJoinedForCreator() public view {
        require(creatorJoinedEventCount == 1, "creator event count");
        require(creatorJoinedEventFieldsCorrect, "creator event fields");
    }

    function testJoinAllowsSharedInviteForDifferentMembers() public {
        vm.expectEmit(true, false, false, true, address(pot));
        emit MemberJoined(ROOMMATE_ONE, 2);
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        vm.prank(ROOMMATE_TWO);
        pot.join(JOIN_CODE);

        require(pot.memberCount() == 3, "member count");
        require(pot.members(1) == ROOMMATE_ONE, "first roommate index");
        require(pot.members(2) == ROOMMATE_TWO, "second roommate index");
        require(pot.memberIndex(ROOMMATE_TWO) == 3, "one-based index");
    }

    function testJoinRejectsWrongInviteCode() public {
        vm.expectRevert(RentPot.InvalidInviteCode.selector);
        vm.prank(ROOMMATE_ONE);
        pot.join(bytes32(uint256(0x9999)));
    }

    function testJoinRejectsReusedInviteForSameAddress() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);

        vm.expectRevert(RentPot.MemberAlreadyJoined.selector);
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
    }

    function testJoinRejectsWhenAllMemberSlotsAreFilled() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        vm.prank(ROOMMATE_TWO);
        pot.join(JOIN_CODE);

        vm.expectRevert(RentPot.MemberLimitReached.selector);
        vm.prank(ROOMMATE_THREE);
        pot.join(JOIN_CODE);
    }

    function testJoinRejectsAfterPotIsActive() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        vm.prank(ROOMMATE_TWO);
        pot.join(JOIN_CODE);
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);
        require(pot.potStatus() == RentPot.PotStatus.Active, "pot should be active");

        vm.expectRevert(RentPot.PotNotDraft.selector);
        vm.prank(ROOMMATE_THREE);
        pot.join(JOIN_CODE);
    }

    function testClaimLandlordRejectsWrongInviteCode() public {
        vm.expectRevert(RentPot.InvalidInviteCode.selector);
        vm.prank(LANDLORD);
        pot.claimLandlord(bytes32(uint256(0x9999)));
    }

    function testMediatorCannotJoin() public {
        address mediator = pot.mediator();
        vm.expectRevert(RentPot.MediatorCannotClaim.selector);
        vm.prank(mediator);
        pot.join(JOIN_CODE);
    }

    function testMediatorCannotClaimLandlord() public {
        address mediator = pot.mediator();
        vm.expectRevert(RentPot.MediatorCannotClaim.selector);
        vm.prank(mediator);
        pot.claimLandlord(LANDLORD_CODE);
    }

    function testClaimLandlordCanOnlyBeClaimedOnce() public {
        vm.expectEmit(true, false, false, false, address(pot));
        emit LandlordClaimed(LANDLORD);
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);

        vm.expectRevert(RentPot.LandlordAlreadyClaimed.selector);
        vm.prank(OTHER_LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);
    }

    function testLandlordCannotJoinWhenLandlordClaimedFirst() public {
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);

        vm.expectRevert(RentPot.LandlordIsMember.selector);
        vm.prank(LANDLORD);
        pot.join(JOIN_CODE);
    }

    function testMemberCannotClaimLandlordWhenMemberJoinedFirst() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);

        vm.expectRevert(RentPot.LandlordIsMember.selector);
        vm.prank(ROOMMATE_ONE);
        pot.claimLandlord(LANDLORD_CODE);
    }

    function testLandlordClaimActivatesPotWhenMemberTargetAlreadyFilled() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        vm.prank(ROOMMATE_TWO);
        pot.join(JOIN_CODE);

        vm.recordLogs();
        vm.expectEmit(true, false, false, false, address(pot));
        emit LandlordClaimed(LANDLORD);
        vm.expectEmit(false, true, false, true, address(pot));
        emit PotActivated(3, LANDLORD);
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);
        require(_countEvents(vm.getRecordedLogs(), address(pot), keccak256("PotActivated(uint256,address)")) == 1, "activation event count");

        require(pot.potStatus() == RentPot.PotStatus.Active, "pot should activate");
        require(pot.landlord() == LANDLORD, "landlord address");
    }

    function testJoinActivatesPotWhenLandlordClaimedFirst() public {
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        vm.recordLogs();
        vm.expectEmit(true, false, false, true, address(pot));
        emit MemberJoined(ROOMMATE_TWO, 3);
        vm.expectEmit(false, true, false, true, address(pot));
        emit PotActivated(3, LANDLORD);
        vm.prank(ROOMMATE_TWO);
        pot.join(JOIN_CODE);
        require(_countEvents(vm.getRecordedLogs(), address(pot), keccak256("PotActivated(uint256,address)")) == 1, "activation event count");

        require(pot.potStatus() == RentPot.PotStatus.Active, "pot should activate");
        require(pot.landlord() == LANDLORD, "landlord address");
    }

    function testContributeRequiresMembership() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_THREE, 1);

        vm.expectRevert(RentPot.NotMember.selector);
        vm.prank(ROOMMATE_THREE);
        pot.contribute(1);
    }

    function testContributeRequiresActivePot() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        _mintAndApprove(ROOMMATE_ONE, 1);

        vm.expectRevert(RentPot.PotNotActive.selector);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(1);
    }

    function testContributeRejectsZeroAmount() public {
        _activatePot();
        vm.expectRevert(RentPot.InvalidAmount.selector);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(0);
    }

    function testContributeRejectsAmountAboveMemberShare() public {
        _activatePot();
        uint256 roommateShare = pot.rentAmount() / pot.memberTarget();
        _mintAndApprove(ROOMMATE_ONE, roommateShare + 1);

        vm.expectRevert(RentPot.ShareExceeded.selector);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(roommateShare + 1);
    }

    function testContributeRejectsAmountAboveRemainingShare() public {
        _activatePot();
        uint256 roommateShare = pot.rentAmount() / pot.memberTarget();
        _mintAndApprove(ROOMMATE_ONE, roommateShare);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(roommateShare - 1);

        vm.expectRevert(RentPot.ShareExceeded.selector);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(2);
    }

    function testContributeStoresCurrentCycleAndTransfersTokens() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_ONE, 2_000_000);

        vm.expectEmit(true, true, false, true, address(pot));
        emit Contributed(0, ROOMMATE_ONE, 2_000_000, 2_000_000);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(2_000_000);

        require(pot.contributed(0, ROOMMATE_ONE) == 2_000_000, "cycle zero contribution");
        require(pot.contributed(1, ROOMMATE_ONE) == 0, "no prepayment to cycle one");
        require(pot.cycleTotal(0) == 2_000_000, "cycle total");
        require(token.balanceOf(address(pot)) == 2_000_000, "pot token balance");
    }

    function testCreatorShareIncludesDivisionRemainder() public {
        _activatePot();
        uint256 creatorShare = pot.rentAmount() / pot.memberTarget() + pot.rentAmount() % pot.memberTarget();
        _mintAndApprove(CREATOR, creatorShare);

        vm.prank(CREATOR);
        pot.contribute(creatorShare);

        require(pot.contributed(0, CREATOR) == creatorShare, "creator remainder included");
    }

    function testContributeWorksOneSecondBeforeRefundCutoff() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_ONE, 1);
        uint256 cutoff = pot.firstDue() + pot.refundAfter();
        vm.warp(cutoff - 1);

        vm.prank(ROOMMATE_ONE);
        pot.contribute(1);

        require(pot.contributed(0, ROOMMATE_ONE) == 1, "one second before cutoff");
    }

    function testContributeWorksAtRefundCutoff() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_ONE, 1);
        uint256 cutoff = pot.firstDue() + pot.refundAfter();
        vm.warp(cutoff);

        vm.prank(ROOMMATE_ONE);
        pot.contribute(1);

        require(pot.contributed(0, ROOMMATE_ONE) == 1, "at cutoff");
    }

    function testContributeRevertsOneSecondAfterRefundCutoff() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_ONE, 1);
        uint256 cutoff = pot.firstDue() + pot.refundAfter();
        vm.warp(cutoff + 1);

        vm.expectRevert(RentPot.CycleExpired.selector);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(1);
    }

    function testLastContributionRecordsFundedAt() public {
        _activatePot();
        uint256 creatorShare = pot.rentAmount() / 3 + pot.rentAmount() % 3;
        uint256 roommateShare = pot.rentAmount() / 3;
        _mintAndApprove(CREATOR, creatorShare);
        _mintAndApprove(ROOMMATE_ONE, roommateShare);
        _mintAndApprove(ROOMMATE_TWO, roommateShare);

        vm.prank(CREATOR);
        pot.contribute(creatorShare);
        vm.prank(ROOMMATE_ONE);
        pot.contribute(roommateShare);
        uint256 lastShareTime = block.timestamp;
        vm.prank(ROOMMATE_TWO);
        pot.contribute(roommateShare);

        require(pot.cycleTotal(0) == pot.rentAmount(), "fully funded");
        require(pot.fundedAt(0) == lastShareTime, "funded timestamp");
    }

    function testWithdrawRequiresMembership() public {
        _activatePot();
        _mintAndApprove(ROOMMATE_THREE, 1);

        vm.expectRevert(RentPot.NotMember.selector);
        vm.prank(ROOMMATE_THREE);
        pot.withdraw(1);
    }

    function testWithdrawRequiresActivePot() public {
        vm.prank(ROOMMATE_ONE);
        pot.join(JOIN_CODE);
        _mintAndApprove(ROOMMATE_ONE, 1);

        vm.expectRevert(RentPot.PotNotActive.selector);
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(1);
    }

    function testWithdrawRejectsZeroAmount() public {
        _activatePot();
        vm.expectRevert(RentPot.InvalidAmount.selector);
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(0);
    }

    function testWithdrawCannotExceedCallersContribution() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);

        vm.expectRevert(RentPot.NothingToWithdraw.selector);
        vm.prank(ROOMMATE_TWO);
        pot.withdraw(1);
    }

    function testWithdrawUpdatesLedgersAndReturnsTokens() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 100);
        uint256 balanceBefore = token.balanceOf(ROOMMATE_ONE);

        vm.expectEmit(true, true, false, true, address(pot));
        emit Withdrawn(0, ROOMMATE_ONE, 40, 60);
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(40);

        require(pot.contributed(0, ROOMMATE_ONE) == 60, "member ledger");
        require(pot.cycleTotal(0) == 60, "cycle ledger");
        require(token.balanceOf(ROOMMATE_ONE) == balanceBefore + 40, "tokens returned");
    }

    function testWithdrawWorksOneSecondBeforeCancelDeadline() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);
        uint256 deadline = pot.firstDue() - pot.cancelWindow();
        vm.warp(deadline - 1);

        vm.prank(ROOMMATE_ONE);
        pot.withdraw(1);
        require(pot.contributed(0, ROOMMATE_ONE) == 0, "withdraw before deadline");
    }

    function testWithdrawRevertsAtCancelDeadline() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);
        vm.warp(pot.firstDue() - pot.cancelWindow());

        vm.expectRevert(RentPot.WithdrawalWindowClosed.selector);
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(1);
    }

    function testWithdrawRevertsOneSecondAfterCancelDeadline() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);
        vm.warp(pot.firstDue() - pot.cancelWindow() + 1);

        vm.expectRevert(RentPot.WithdrawalWindowClosed.selector);
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(1);
    }

    function testWithdrawClearsFundedAtWhenCycleBecomesUnderfunded() public {
        _activatePot();
        uint256 creatorShare = pot.rentAmount() / 3 + pot.rentAmount() % 3;
        uint256 roommateShare = pot.rentAmount() / 3;
        _contribute(CREATOR, creatorShare);
        _contribute(ROOMMATE_ONE, roommateShare);
        _contribute(ROOMMATE_TWO, roommateShare);
        require(pot.fundedAt(0) != 0, "cycle initially funded");
        vm.warp(pot.firstDue() - pot.cancelWindow() - 1);

        vm.prank(ROOMMATE_ONE);
        pot.withdraw(1);

        require(pot.cycleTotal(0) == pot.rentAmount() - 1, "cycle underfunded");
        require(pot.fundedAt(0) == 0, "funded timestamp cleared");
    }

    function testReleaseRevertsOneSecondBeforeDueDate() public {
        _fundPot(pot);
        vm.warp(pot.firstDue() - 1);

        vm.expectRevert(RentPot.CycleNotDue.selector);
        pot.release(0);
    }

    function testReleaseWorksAtExactDueDateAndPaysLandlord() public {
        _fundPot(pot);
        uint256 dueDate = pot.firstDue();
        vm.warp(dueDate);

        vm.expectEmit(true, true, true, true, address(pot));
        emit RentReleased(1, 0, LANDLORD, pot.rentAmount(), pot.fundedAt(0), false);
        pot.release(0);

        require(pot.cycleStatus(0) == RentPot.CycleStatus.Released, "released status");
        require(pot.settledCycles() == 1, "settled cycle count");
        require(pot.receiptCount() == 1, "receipt count");
        require(token.balanceOf(LANDLORD) == pot.rentAmount(), "landlord paid rent");
    }

    function testReleaseRejectsUnderfundedCycle() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);
        vm.warp(pot.firstDue());

        vm.expectRevert(RentPot.CycleNotFunded.selector);
        pot.release(0);
    }

    function testReleaseRejectsLaterCycleBeforeCurrentCycle() public {
        _activatePot();
        vm.expectRevert(RentPot.WrongCycle.selector);
        pot.release(1);
    }

    function testReleaseRejectsDoubleCall() public {
        _fundPot(pot);
        vm.warp(pot.firstDue());
        pot.release(0);

        vm.expectRevert(RentPot.CycleAlreadySettled.selector);
        pot.release(0);
    }

    function testReleaseIsNotLateOneSecondBeforeGraceCutoff() public {
        _fundBeforeLastShare();
        uint256 fundedTimestamp = pot.firstDue() + pot.grace() - 1;
        vm.warp(fundedTimestamp);
        _contribute(ROOMMATE_TWO, pot.rentAmount() / pot.memberTarget());

        vm.expectEmit(true, true, true, true, address(pot));
        emit RentReleased(1, 0, LANDLORD, pot.rentAmount(), fundedTimestamp, false);
        pot.release(0);
    }

    function testReleaseIsLateOneSecondAfterGraceCutoff() public {
        _fundBeforeLastShare();
        uint256 fundedTimestamp = pot.firstDue() + pot.grace() + 1;
        vm.warp(fundedTimestamp);
        _contribute(ROOMMATE_TWO, pot.rentAmount() / pot.memberTarget());

        vm.expectEmit(true, true, true, true, address(pot));
        emit RentReleased(1, 0, LANDLORD, pot.rentAmount(), fundedTimestamp, true);
        pot.release(0);
    }

    function testLastReleaseCompletesPot() public {
        RentPot.RentParams memory params = _paramsForCycles(1);
        RentPot oneCyclePot = new RentPot(CREATOR, params);
        _fundPot(oneCyclePot);
        vm.warp(oneCyclePot.firstDue());

        vm.expectEmit(true, true, true, true, address(oneCyclePot));
        emit RentReleased(1, 0, LANDLORD, oneCyclePot.rentAmount(), oneCyclePot.fundedAt(0), false);
        vm.expectEmit(false, false, false, false, address(oneCyclePot));
        emit PotCompleted();
        oneCyclePot.release(0);

        require(oneCyclePot.potStatus() == RentPot.PotStatus.Completed, "pot completed");
    }

    function testMarkFailedRevertsOneSecondBeforeRefundDeadline() public {
        _activatePot();
        uint256 deadline = pot.firstDue() + pot.refundAfter();
        vm.warp(deadline - 1);
        vm.expectRevert(RentPot.RefundNotReady.selector);
        pot.markFailed(0);
    }

    function testMarkFailedRevertsAtRefundDeadline() public {
        _activatePot();
        vm.warp(pot.firstDue() + pot.refundAfter());
        vm.expectRevert(RentPot.RefundNotReady.selector);
        pot.markFailed(0);
    }

    function testMarkFailedWorksOneSecondAfterRefundDeadline() public {
        _activatePot();
        uint256 deadline = pot.firstDue() + pot.refundAfter();
        vm.warp(deadline + 1);
        vm.expectEmit(true, false, false, true, address(pot));
        emit CycleFailed(0, 0);
        pot.markFailed(0);
        require(pot.cycleStatus(0) == RentPot.CycleStatus.Failed, "failed status");
        require(pot.settledCycles() == 1, "cursor advanced");
    }

    function testMarkFailedRejectsFullyFundedCycle() public {
        _fundPot(pot);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        vm.expectRevert(RentPot.CycleFullyFunded.selector);
        pot.markFailed(0);
    }

    function testMarkFailedRejectsLaterCycleFirst() public {
        vm.expectRevert(RentPot.WrongCycle.selector);
        pot.markFailed(1);
    }

    function testMarkFailedRejectsDoubleCall() public {
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        vm.expectRevert(RentPot.CycleAlreadySettled.selector);
        pot.markFailed(0);
    }

    function testPotCompletesAfterFailedLastCycle() public {
        RentPot.RentParams memory params = _paramsForCycles(1);
        RentPot oneCyclePot = new RentPot(CREATOR, params);
        _activatePotFor(oneCyclePot);
        vm.warp(oneCyclePot.firstDue() + oneCyclePot.refundAfter() + 1);
        oneCyclePot.markFailed(0);
        require(oneCyclePot.potStatus() == RentPot.PotStatus.Completed, "failed last cycle completes");
    }

    function testClaimRefundPaysExactAmountAndUpdatesLedgers() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 137);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        uint256 balanceBefore = token.balanceOf(ROOMMATE_ONE);
        vm.expectEmit(true, true, false, true, address(pot));
        emit Refunded(0, ROOMMATE_ONE, 137);
        vm.prank(ROOMMATE_ONE);
        pot.claimRefund(0);
        require(token.balanceOf(ROOMMATE_ONE) == balanceBefore + 137, "exact amount paid");
        require(pot.contributed(0, ROOMMATE_ONE) == 0, "contribution cleared");
        require(pot.refunded(0, ROOMMATE_ONE) == 137, "member refund ledger");
        require(pot.cycleRefundedTotal(0) == 137, "cycle refund ledger");
    }

    function testClaimRefundRejectsDoubleClaim() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 1);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        vm.prank(ROOMMATE_ONE);
        pot.claimRefund(0);
        vm.expectRevert(RentPot.NothingToRefund.selector);
        vm.prank(ROOMMATE_ONE);
        pot.claimRefund(0);
    }

    function testClaimRefundRejectsNonContributor() public {
        _activatePot();
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        vm.expectRevert(RentPot.NothingToRefund.selector);
        vm.prank(ROOMMATE_ONE);
        pot.claimRefund(0);
    }

    function testClaimRefundRejectsNonFailedCycle() public {
        _activatePot();
        vm.expectRevert(RentPot.CycleNotFailed.selector);
        vm.prank(ROOMMATE_ONE);
        pot.claimRefund(0);
    }

    function testClaimRefundWorksAfterPotCompleted() public {
        RentPot.RentParams memory params = _paramsForCycles(1);
        RentPot oneCyclePot = new RentPot(CREATOR, params);
        _activatePotFor(oneCyclePot);
        _contributeTo(oneCyclePot, ROOMMATE_ONE, 73);
        vm.warp(oneCyclePot.firstDue() + oneCyclePot.refundAfter() + 1);
        oneCyclePot.markFailed(0);
        require(oneCyclePot.potStatus() == RentPot.PotStatus.Completed, "completed before claim");
        uint256 beforeBalance = token.balanceOf(ROOMMATE_ONE);
        vm.prank(ROOMMATE_ONE);
        oneCyclePot.claimRefund(0);
        require(token.balanceOf(ROOMMATE_ONE) == beforeBalance + 73, "refund after completion");
    }

    function testContributeAndWithdrawUseNextCycleAfterRelease() public {
        _fundPot(pot);
        vm.warp(pot.firstDue());
        pot.release(0);
        require(pot.currentCycle() == 1, "cursor advanced after release");

        _contribute(ROOMMATE_ONE, 100);
        require(pot.contributed(0, ROOMMATE_ONE) == pot.shareOf(ROOMMATE_ONE, pot.rentAmount()), "cycle zero settled ledger retained");
        require(pot.contributed(1, ROOMMATE_ONE) == 100, "contribution assigned to next cycle");
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(40);
        require(pot.contributed(1, ROOMMATE_ONE) == 60, "withdrawal assigned to next cycle");
        require(pot.cycleTotal(1) == 60, "next cycle total updated");
    }

    function testContributeAndWithdrawUseNextCycleAfterFailure() public {
        _activatePot();
        _contribute(ROOMMATE_ONE, 80);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        require(pot.currentCycle() == 1, "cursor advanced after failure");

        _contribute(ROOMMATE_ONE, 100);
        require(pot.contributed(0, ROOMMATE_ONE) == 80, "failed cycle ledger retained");
        require(pot.contributed(1, ROOMMATE_ONE) == 100, "contribution assigned to next cycle");
        vm.prank(ROOMMATE_ONE);
        pot.withdraw(40);
        require(pot.contributed(1, ROOMMATE_ONE) == 60, "withdrawal assigned to next cycle");
        require(pot.cycleTotal(1) == 60, "next cycle total updated");
    }

    function _activatePot() private {
        _activatePotFor(pot);
    }

    function _activatePotFor(RentPot targetPot) private {
        vm.prank(ROOMMATE_ONE);
        targetPot.join(JOIN_CODE);
        vm.prank(ROOMMATE_TWO);
        targetPot.join(JOIN_CODE);
        vm.prank(LANDLORD);
        targetPot.claimLandlord(LANDLORD_CODE);
    }

    function _mintAndApprove(address member, uint256 amount) private {
        _mintAndApproveFor(pot, member, amount);
    }

    function _mintAndApproveFor(RentPot targetPot, address member, uint256 amount) private {
        token.mint(member, amount);
        vm.prank(member);
        token.approve(address(targetPot), amount);
    }

    function _contribute(address member, uint256 amount) private {
        _mintAndApprove(member, amount);
        vm.prank(member);
        pot.contribute(amount);
    }

    function _fundPot(RentPot targetPot) private {
        _activatePotFor(targetPot);
        uint256 creatorShare = targetPot.shareOf(CREATOR, targetPot.rentAmount());
        uint256 roommateOneShare = targetPot.shareOf(ROOMMATE_ONE, targetPot.rentAmount());
        uint256 roommateTwoShare = targetPot.shareOf(ROOMMATE_TWO, targetPot.rentAmount());
        _contributeTo(targetPot, CREATOR, creatorShare);
        _contributeTo(targetPot, ROOMMATE_ONE, roommateOneShare);
        _contributeTo(targetPot, ROOMMATE_TWO, roommateTwoShare);
    }

    function _fundBeforeLastShare() private {
        _activatePot();
        _contribute(CREATOR, pot.shareOf(CREATOR, pot.rentAmount()));
        _contribute(ROOMMATE_ONE, pot.shareOf(ROOMMATE_ONE, pot.rentAmount()));
    }

    function _contributeTo(RentPot targetPot, address member, uint256 amount) private {
        _mintAndApproveFor(targetPot, member, amount);
        vm.prank(member);
        targetPot.contribute(amount);
    }

    function _paramsForCycles(uint256 cycleCount) private view returns (RentPot.RentParams memory params) {
        params.token = address(token);
        params.rentAmount = 10_000_000;
        params.cycles = cycleCount;
        params.period = 30 days;
        params.firstDue = block.timestamp + 7 days;
        params.grace = 1 days;
        params.cancelWindow = 1 days;
        params.refundAfter = 7 days;
        params.memberTarget = 3;
        params.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        params.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        params.mediator = address(0xCAFE);
        params.claimWindow = 30 days;
        params.disputeWindow = 7 days;
        params.mediatorTimeout = 14 days;
    }

    function _countEvents(Vm.Log[] memory logs, address emitter, bytes32 topic) private pure returns (uint256 count) {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == emitter && logs[i].topics.length > 0 && logs[i].topics[0] == topic) {
                count += 1;
            }
        }
    }
}

contract RentPotConstructorValidationTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    bytes32 private constant CODE_HASH = keccak256("test invite code");

    function setUp() public {
        vm.warp(1_800_000_000);
    }

    function testConstructorRejectsMemberTargetBelowTwo() public {
        RentPot.RentParams memory params = _validParams();
        params.memberTarget = 1;
        vm.expectRevert(RentPot.InvalidMemberTarget.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroToken() public {
        RentPot.RentParams memory params = _validParams();
        params.token = address(0);
        vm.expectRevert(RentPot.InvalidToken.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroJoinCodeHash() public {
        RentPot.RentParams memory params = _validParams();
        params.joinCodeHash = bytes32(0);
        vm.expectRevert(RentPot.MissingJoinCodeHash.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroLandlordCodeHash() public {
        RentPot.RentParams memory params = _validParams();
        params.landlordCodeHash = bytes32(0);
        vm.expectRevert(RentPot.MissingLandlordCodeHash.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroRentAmount() public {
        RentPot.RentParams memory params = _validParams();
        params.rentAmount = 0;
        vm.expectRevert(RentPot.InvalidRentAmount.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroCycles() public {
        RentPot.RentParams memory params = _validParams();
        params.cycles = 0;
        vm.expectRevert(RentPot.InvalidCycleCount.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroPeriod() public {
        RentPot.RentParams memory params = _validParams();
        params.period = 0;
        vm.expectRevert(RentPot.InvalidPeriod.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsFirstDueAtCurrentTimestamp() public {
        RentPot.RentParams memory params = _validParams();
        params.firstDue = block.timestamp;
        vm.expectRevert(RentPot.InvalidFirstDue.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRequiresRefundAfterGreaterThanGrace() public {
        RentPot.RentParams memory params = _validParams();
        params.refundAfter = params.grace;
        vm.expectRevert(RentPot.InvalidRefundGrace.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRequiresCancelWindowLessThanPeriod() public {
        RentPot.RentParams memory params = _validParams();
        params.cancelWindow = params.period;
        vm.expectRevert(RentPot.InvalidCancelWindow.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsZeroMediator() public {
        RentPot.RentParams memory params = _validParams();
        params.mediator = address(0);
        vm.expectRevert(RentPot.InvalidMediator.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRejectsMediatorEqualToCreator() public {
        RentPot.RentParams memory params = _validParams();
        params.mediator = CREATOR;
        vm.expectRevert(RentPot.MediatorIsCreator.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRequiresClaimWindow() public {
        RentPot.RentParams memory params = _validParams();
        params.claimWindow = 0;
        vm.expectRevert(RentPot.InvalidClaimWindow.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRequiresDisputeWindow() public {
        RentPot.RentParams memory params = _validParams();
        params.disputeWindow = 0;
        vm.expectRevert(RentPot.InvalidDisputeWindow.selector);
        new RentPot(CREATOR, params);
    }

    function testConstructorRequiresMediatorTimeout() public {
        RentPot.RentParams memory params = _validParams();
        params.mediatorTimeout = 0;
        vm.expectRevert(RentPot.InvalidMediatorTimeout.selector);
        new RentPot(CREATOR, params);
    }

    function testDemoTimerConfigurationPassesValidation() public {
        RentPot.RentParams memory params = _validParams();
        params.period = 120;
        params.grace = 30;
        params.cancelWindow = 30;
        params.refundAfter = 60;
        new RentPot(CREATOR, params);
    }

    function _validParams() private view returns (RentPot.RentParams memory params) {
        params.token = address(0xF00D);
        params.rentAmount = 10_000_000;
        params.cycles = 3;
        params.period = 30 days;
        params.firstDue = block.timestamp + 7 days;
        params.grace = 1 days;
        params.cancelWindow = 1 days;
        params.refundAfter = 7 days;
        params.memberTarget = 2;
        params.joinCodeHash = CODE_HASH;
        params.landlordCodeHash = CODE_HASH;
        params.mediator = address(0xCAFE);
        params.claimWindow = 30 days;
        params.disputeWindow = 7 days;
        params.mediatorTimeout = 14 days;
    }
}

contract RentPotRefundReentrancyTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant MEMBER = address(0xB0B);
    address private constant LANDLORD = address(0xD00D);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    function testReentrantTokenCannotReenterClaimRefund() public {
        vm.warp(1_800_000_000);
        ReentrantRefundToken token = new ReentrantRefundToken();
        RentPot.RentParams memory params;
        params.token = address(token);
        params.rentAmount = 100;
        params.cycles = 1;
        params.period = 120;
        params.firstDue = block.timestamp + 120;
        params.grace = 30;
        params.cancelWindow = 30;
        params.refundAfter = 60;
        params.memberTarget = 2;
        params.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        params.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        params.mediator = address(0xCAFE);
        params.claimWindow = 1;
        params.disputeWindow = 1;
        params.mediatorTimeout = 1;
        RentPot pot = new RentPot(CREATOR, params);
        vm.prank(MEMBER);
        pot.join(JOIN_CODE);
        vm.prank(LANDLORD);
        pot.claimLandlord(LANDLORD_CODE);
        token.mint(MEMBER, 25);
        vm.prank(MEMBER);
        token.approve(address(pot), 25);
        vm.prank(MEMBER);
        pot.contribute(25);
        vm.warp(params.firstDue + params.refundAfter + 1);
        pot.markFailed(0);
        token.setCallbackTarget(address(pot));
        vm.prank(MEMBER);
        pot.claimRefund(0);
        require(token.callbackBlocked(), "reentrant claim rejected");
        require(pot.refunded(0, MEMBER) == 25, "only one refund recorded");
        require(token.balanceOf(MEMBER) == 25, "only one refund paid");
    }
}

contract RentPotNextActionTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant MEMBER = address(0xB0B);
    address private constant OUTSIDER = address(0xB0C);
    address private constant LANDLORD = address(0xD00D);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    function testDraftNonmemberHintTable() public {
        vm.warp(1_800_000_000);
        uint256[2] memory targets = [uint256(2), 3];
        RentPot.NextAction[2] memory expected = [RentPot.NextAction.ClaimLandlord, RentPot.NextAction.JoinPot];
        for (uint256 i; i < targets.length; ++i) {
            RentPot pot = new RentPot(CREATOR, _params(address(0xF00D), targets[i], 2));
            if (targets[i] == 2) {
                vm.prank(MEMBER);
                pot.join(JOIN_CODE);
            }
            require(pot.nextActionFor(OUTSIDER) == expected[i], "draft nonmember hint");
        }
    }

    function testMemberContributeAndWithdrawHints() public {
        vm.warp(1_800_000_000);
        RentPotTestToken token = new RentPotTestToken();
        RentPot pot = new RentPot(CREATOR, _params(address(token), 2, 2));
        _activate(pot);
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.Contribute, "contribute action");
        token.mint(MEMBER, 50);
        vm.prank(MEMBER);
        token.approve(address(pot), 50);
        vm.prank(MEMBER);
        pot.contribute(50);
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.Withdraw, "withdraw action");
    }

    function testFundedDueCycleReturnsTriggerReleaseHint() public {
        vm.warp(1_800_000_000);
        RentPotTestToken token = new RentPotTestToken();
        RentPot pot = new RentPot(CREATOR, _params(address(token), 2, 2));
        _activate(pot);
        token.mint(CREATOR, 50);
        token.mint(MEMBER, 50);
        vm.prank(CREATOR); token.approve(address(pot), 50);
        vm.prank(MEMBER); token.approve(address(pot), 50);
        vm.prank(CREATOR); pot.contribute(50);
        vm.prank(MEMBER); pot.contribute(50);
        vm.warp(pot.firstDue());
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.TriggerRelease, "release action");
    }

    function testClaimRefundHintAfterFailedCycleCompletesPot() public {
        vm.warp(1_800_000_000);
        RentPotTestToken token = new RentPotTestToken();
        RentPot pot = new RentPot(CREATOR, _params(address(token), 2, 1));
        _activate(pot);
        token.mint(MEMBER, 50);
        vm.prank(MEMBER); token.approve(address(pot), 50);
        vm.prank(MEMBER); pot.contribute(50);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        pot.markFailed(0);
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.ClaimRefund, "claim refund action");
        vm.prank(MEMBER); pot.claimRefund(0);
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.None, "completed none action");
    }

    function testWaitHintAfterContributionWindowExpires() public {
        vm.warp(1_800_000_000);
        RentPotTestToken token = new RentPotTestToken();
        RentPot pot = new RentPot(CREATOR, _params(address(token), 2, 2));
        _activate(pot);
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        require(pot.nextActionFor(MEMBER) == RentPot.NextAction.Wait, "wait action");
    }

    function testCycleInfoAndCurrentCycleViews() public {
        vm.warp(1_800_000_000);
        RentPot pot = new RentPot(CREATOR, _params(address(0xF00D), 2, 2));
        (uint256 dueDate, uint256 total, uint256 fundedTimestamp, RentPot.CycleStatus status) = pot.cycleInfo(1);
        require(dueDate == pot.firstDue() + pot.period(), "cycle due date");
        require(total == 0 && fundedTimestamp == 0 && status == RentPot.CycleStatus.Open, "cycle initial data");
        require(pot.currentCycle() == 0, "current cycle starts at zero");
    }

    function _activate(RentPot pot) private {
        vm.prank(MEMBER); pot.join(JOIN_CODE);
        vm.prank(LANDLORD); pot.claimLandlord(LANDLORD_CODE);
    }

    function _params(address token, uint256 target, uint256 cycleCount) private view returns (RentPot.RentParams memory p) {
        p.token = token;
        p.rentAmount = 100;
        p.cycles = cycleCount;
        p.period = 120;
        p.firstDue = block.timestamp + 120;
        p.grace = 30;
        p.cancelWindow = 30;
        p.refundAfter = 60;
        p.memberTarget = target;
        p.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        p.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        p.mediator = address(0xCAFE);
        p.claimWindow = 1;
        p.disputeWindow = 1;
        p.mediatorTimeout = 1;
    }
}

contract RentPotShareTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));

    function setUp() public {
        vm.warp(1_800_000_000);
    }

    function testSharesSumExactlyForSeveralTotalsAndMemberCounts() public {
        uint256[7] memory totals = [uint256(1), 2, 3, 5, 7, 101, 1_000_003];

        for (uint256 target = 2; target <= 5; ++target) {
            RentPot pot = new RentPot(CREATOR, _params(target));
            for (uint256 i = 1; i < target; ++i) {
                vm.prank(address(uint160(0x1000 + i)));
                pot.join(JOIN_CODE);
            }

            for (uint256 totalIndex; totalIndex < totals.length; ++totalIndex) {
                uint256 shareSum;
                for (uint256 memberIndex; memberIndex < target; ++memberIndex) {
                    shareSum += pot.shareOf(pot.members(memberIndex), totals[totalIndex]);
                }
                require(shareSum == totals[totalIndex], "shares must sum to total");
            }
        }
    }

    function testShareOfRejectsNonMember() public {
        RentPot pot = new RentPot(CREATOR, _params(2));
        vm.expectRevert(RentPot.NotMember.selector);
        pot.shareOf(address(0xBAD), 100);
    }

    function testMemberStatusUsesShareOfAndCurrentCycle() public {
        RentPot pot = new RentPot(CREATOR, _params(3));
        (bool joined, uint256 share, uint256 currentContribution, uint256 cycleIndex) = pot.memberStatus(CREATOR);
        require(joined, "creator joined");
        require(share == pot.shareOf(CREATOR, pot.rentAmount()), "share from shareOf");
        require(currentContribution == 0, "no current contribution");
        require(cycleIndex == 0, "first unsettled cycle");

        (joined, share,, cycleIndex) = pot.memberStatus(address(0xBAD));
        require(!joined && share == 0 && cycleIndex == 0, "non-member status");
    }

    function testRefundedLedgerIsAmountBased() public {
        RentPot pot = new RentPot(CREATOR, _params(2));
        require(pot.refunded(0, address(0xB01)) == 0, "refund amount starts at zero");
    }

    function _params(uint256 target) private view returns (RentPot.RentParams memory params) {
        params.token = address(0xF00D);
        params.rentAmount = 101;
        params.cycles = 3;
        params.period = 120;
        params.firstDue = block.timestamp + 120;
        params.grace = 30;
        params.cancelWindow = 30;
        params.refundAfter = 60;
        params.memberTarget = target;
        params.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        params.landlordCodeHash = keccak256("landlord");
        params.claimWindow = 1;
        params.disputeWindow = 1;
        params.mediatorTimeout = 1;
        params.mediator = address(0xCAFE);
    }
}
