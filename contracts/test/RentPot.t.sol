// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "../src/RentPot.sol";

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

    RentPot private pot;
    uint256 private creatorJoinedEventCount;
    bool private creatorJoinedEventFieldsCorrect;

    function setUp() public {
        vm.warp(1_800_000_000);
        RentPot.RentParams memory params;
        params.token = address(0xF00D);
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
    }
}
