// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "../src/RentPot.sol";
import {DepositEscrow} from "../src/DepositEscrow.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface ScenarioVm {
    function warp(uint256 timestamp) external;
    function prank(address sender) external;
    function expectRevert(bytes4 revertData) external;
    function expectEmit(bool checkTopic1, bool checkTopic2, bool checkTopic3, bool checkData, address emitter) external;
}

contract ScenarioToken is ERC20 {
    constructor() ERC20("Scenario USD", "sUSD") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract RentPotScenarios {
    ScenarioVm private constant vm = ScenarioVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant ROOMMATE_A = address(0xB0B);
    address private constant ROOMMATE_B = address(0xB0C);
    address private constant ROOMMATE_C = address(0xB0D);
    address private constant LANDLORD = address(0xD00D);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    event RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late);
    event CycleFailed(uint256 indexed cycle, uint256 cycleTotal);
    event Refunded(uint256 indexed cycle, address indexed member, uint256 amount);

    ScenarioToken private token;
    RentPot private pot;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new ScenarioToken();
        pot = _newPot(4, 3);
        _activate(pot);
    }

    function testS1HappyPathThreeCyclesThreeReceipts() public {
        address[4] memory members = [CREATOR, ROOMMATE_A, ROOMMATE_B, ROOMMATE_C];
        for (uint256 cycle; cycle < 3; ++cycle) {
            for (uint256 i; i < members.length; ++i) {
                _contribute(pot, members[i], pot.shareOf(members[i], pot.rentAmount()));
            }
            vm.warp(pot.firstDue() + cycle * pot.period());
            vm.expectEmit(true, true, true, true, address(pot));
            emit RentReleased(cycle + 1, cycle, LANDLORD, 101, pot.fundedAt(cycle), false);
            pot.release(cycle);
        }
        require(token.balanceOf(LANDLORD) == 303, "landlord receives three rents");
        require(pot.receiptCount() == 3, "three receipts");
        require(pot.potStatus() == RentPot.PotStatus.Completed, "pot completed");
    }

    function testS2OneRoommateDefaultsAndOtherThreeRecover() public {
        address[3] memory payers = [CREATOR, ROOMMATE_A, ROOMMATE_B];
        uint256[3] memory balancesBefore;
        for (uint256 i; i < payers.length; ++i) {
            balancesBefore[i] = token.balanceOf(payers[i]);
            _contribute(pot, payers[i], pot.shareOf(payers[i], pot.rentAmount()));
        }
        vm.warp(pot.firstDue() + pot.refundAfter() + 1);
        vm.expectEmit(true, false, false, true, address(pot));
        emit CycleFailed(0, 76);
        pot.markFailed(0);
        require(token.balanceOf(LANDLORD) == 0, "no landlord payout");
        for (uint256 i; i < payers.length; ++i) {
            uint256 refund = pot.contributed(0, payers[i]);
            vm.expectEmit(true, true, false, true, address(pot));
            emit Refunded(0, payers[i], refund);
            vm.prank(payers[i]); pot.claimRefund(0);
            require(token.balanceOf(payers[i]) == balancesBefore[i] + refund, "contributor recovered exact share");
        }
        require(token.balanceOf(address(pot)) == 0, "failed cycle emptied by pull refunds");
    }

    function testS3CancelWithinWindowAndRejectAtDeadline() public {
        uint256 beforeBalance = token.balanceOf(ROOMMATE_A);
        _contribute(pot, ROOMMATE_A, 10);
        vm.warp(pot.firstDue() - pot.cancelWindow() - 1);
        vm.prank(ROOMMATE_A); pot.withdraw(10);
        require(token.balanceOf(ROOMMATE_A) == beforeBalance + 10, "withdrawn before deadline");
        _contribute(pot, ROOMMATE_A, 10);
        vm.warp(pot.firstDue() - pot.cancelWindow());
        vm.expectRevert(RentPot.WithdrawalWindowClosed.selector);
        vm.prank(ROOMMATE_A); pot.withdraw(10);
    }

    function testS4LateButCompleteReleaseEmitsLateReceipt() public {
        address[3] memory earlyPayers = [CREATOR, ROOMMATE_A, ROOMMATE_B];
        for (uint256 i; i < earlyPayers.length; ++i) {
            _contribute(pot, earlyPayers[i], pot.shareOf(earlyPayers[i], pot.rentAmount()));
        }
        uint256 lateTime = pot.firstDue() + pot.grace() + 1;
        vm.warp(lateTime);
        _contribute(pot, ROOMMATE_C, pot.shareOf(ROOMMATE_C, pot.rentAmount()));
        vm.expectEmit(true, true, true, true, address(pot));
        emit RentReleased(1, 0, LANDLORD, 101, lateTime, true);
        pot.release(0);
        require(token.balanceOf(LANDLORD) == 101 && pot.receiptCount() == 1, "late rent paid with receipt");
    }

    function testS8WrongAndReusedInviteCodesRevert() public {
        RentPot unfilled = _newPot(4, 1);
        vm.expectRevert(RentPot.InvalidInviteCode.selector);
        vm.prank(ROOMMATE_A); unfilled.join(bytes32(uint256(0x9999)));
        vm.prank(ROOMMATE_A); unfilled.join(JOIN_CODE);
        vm.expectRevert(RentPot.MemberAlreadyJoined.selector);
        vm.prank(ROOMMATE_A); unfilled.join(JOIN_CODE);
    }

    function testS9RoundingSharesSumExactlyToRent() public view {
        uint256 sum;
        for (uint256 i; i < pot.memberCount(); ++i) sum += pot.shareOf(pot.members(i), pot.rentAmount());
        require(sum == pot.rentAmount(), "rounded shares equal rent");
        require(pot.shareOf(CREATOR, 101) == 26, "creator receives remainder");
    }

    function _newPot(uint256 target, uint256 cycles_) private returns (RentPot deployed) {
        RentPot.RentParams memory p;
        p.token = address(token);
        p.rentAmount = 101;
        p.cycles = cycles_;
        p.period = 120;
        p.firstDue = block.timestamp + 120;
        p.grace = 30;
        p.cancelWindow = 30;
        p.refundAfter = 60;
        p.memberTarget = target;
        p.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        p.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        p.depositAmount = 101;
        p.mediator = address(0xCAFE);
        p.claimWindow = 30;
        p.disputeWindow = 20;
        p.mediatorTimeout = 40;
        deployed = new RentPot(CREATOR, p);
    }

    function _activate(RentPot target) private {
        vm.prank(ROOMMATE_A); target.join(JOIN_CODE);
        vm.prank(ROOMMATE_B); target.join(JOIN_CODE);
        if (target.memberTarget() == 4) vm.prank(ROOMMATE_C); target.join(JOIN_CODE);
        vm.prank(LANDLORD); target.claimLandlord(LANDLORD_CODE);
    }

    function _contribute(RentPot target, address member, uint256 amount) private {
        token.mint(member, amount);
        vm.prank(member); token.approve(address(target), amount);
        vm.prank(member); target.contribute(amount);
    }
}

contract DepositEscrowScenarios {
    ScenarioVm private constant vm = ScenarioVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant ROOMMATE_A = address(0xB0B);
    address private constant ROOMMATE_B = address(0xB0C);
    address private constant LANDLORD = address(0xD00D);
    address private constant MEDIATOR = address(0xCAFE);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    event FullRefundSettled(address indexed triggeredBy, uint256 totalRefundEntitlement);
    event Finalized(uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event Resolved(address indexed mediator, uint256 amountToLandlord, uint256 totalRefundEntitlement);

    ScenarioToken private token;
    RentPot private pot;
    DepositEscrow private escrow;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new ScenarioToken();
        RentPot.RentParams memory p;
        p.token = address(token);
        p.rentAmount = 101;
        p.cycles = 1;
        p.period = 120;
        p.firstDue = block.timestamp + 120;
        p.grace = 30;
        p.cancelWindow = 30;
        p.refundAfter = 60;
        p.memberTarget = 3;
        p.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        p.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        p.depositAmount = 101;
        p.mediator = MEDIATOR;
        p.claimWindow = 30;
        p.disputeWindow = 20;
        p.mediatorTimeout = 40;
        pot = new RentPot(CREATOR, p);
        vm.prank(ROOMMATE_A); pot.join(JOIN_CODE);
        vm.prank(ROOMMATE_B); pot.join(JOIN_CODE);
        vm.prank(LANDLORD); pot.claimLandlord(LANDLORD_CODE);
        escrow = new DepositEscrow(address(pot));
    }

    function testS5DepositCleanFullRefund() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + pot.claimWindow() + 1);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit FullRefundSettled(ROOMMATE_A, 101);
        vm.prank(ROOMMATE_A); escrow.claimFullRefund();
        uint256 creatorBefore = token.balanceOf(CREATOR);
        uint256 aBefore = token.balanceOf(ROOMMATE_A);
        uint256 bBefore = token.balanceOf(ROOMMATE_B);
        vm.prank(CREATOR); escrow.claimRefund();
        vm.prank(ROOMMATE_A); escrow.claimRefund();
        vm.prank(ROOMMATE_B); escrow.claimRefund();
        require(token.balanceOf(CREATOR) == creatorBefore + 35, "creator gets exact deposit back");
        require(token.balanceOf(ROOMMATE_A) == aBefore + 33, "roommate A gets exact deposit back");
        require(token.balanceOf(ROOMMATE_B) == bBefore + 33, "roommate B gets exact deposit back");
    }

    function testS6DeductionWithoutDisputePaysLandlordAndRefundsRemainder() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + 1);
        vm.prank(LANDLORD); escrow.proposeDeduction(17, bytes32("damage"));
        vm.warp(escrow.proposedAt() + pot.disputeWindow() + 1);
        uint256 landlordBefore = token.balanceOf(LANDLORD);
        vm.expectEmit(false, false, false, true, address(escrow));
        emit Finalized(17, 84);
        escrow.finalize();
        require(token.balanceOf(LANDLORD) == landlordBefore + 17, "landlord gets deduction");
        require(escrow.amountToLandlord() + escrow.totalRefundEntitlement() == 101, "deduction and refunds conserve deposits");
        require(escrow.refundEntitlement(CREATOR) == 30, "creator receives rounding remainder");
        require(escrow.refundEntitlement(ROOMMATE_A) == 27 && escrow.refundEntitlement(ROOMMATE_B) == 27, "other shares floor proportionally");
    }

    function testS7DisputeAndMediatorResolveBalances() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + 1);
        vm.prank(LANDLORD); escrow.proposeDeduction(23, bytes32("damage"));
        vm.prank(ROOMMATE_A); escrow.dispute();
        uint256 landlordBefore = token.balanceOf(LANDLORD);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit Resolved(MEDIATOR, 23, 78);
        vm.prank(MEDIATOR); escrow.resolve(23);
        require(token.balanceOf(LANDLORD) == landlordBefore + 23, "mediated landlord amount");
        require(escrow.amountToLandlord() + escrow.totalRefundEntitlement() == 101, "resolution conserves deposits");
        require(escrow.status() == DepositEscrow.Status.Settled, "resolution settles escrow");
    }

    function _depositAll() private {
        _deposit(CREATOR);
        _deposit(ROOMMATE_A);
        _deposit(ROOMMATE_B);
    }

    function _deposit(address tenant) private {
        uint256 amount = pot.shareOf(tenant, pot.depositAmount());
        token.mint(tenant, amount);
        vm.prank(tenant); token.approve(address(escrow), amount);
        vm.prank(tenant); escrow.deposit();
    }
}
