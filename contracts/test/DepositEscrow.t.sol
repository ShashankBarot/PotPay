// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DepositEscrow} from "../src/DepositEscrow.sol";
import {RentPot} from "../src/RentPot.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface EscrowVm {
    function warp(uint256 timestamp) external;
    function prank(address sender) external;
    function expectRevert(bytes4 revertData) external;
    function expectEmit(bool checkTopic1, bool checkTopic2, bool checkTopic3, bool checkData, address emitter) external;
}

contract EscrowTestToken is ERC20 {
    constructor() ERC20("Escrow Test Token", "ETT") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract DepositEscrowTest {
    EscrowVm private constant vm = EscrowVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant TENANT_ONE = address(0xB0B);
    address private constant TENANT_TWO = address(0xB0C);
    address private constant LANDLORD = address(0xD00D);
    address private constant MEDIATOR = address(0xCAFE);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    event DepositMade(address indexed tenant, uint256 amount);
    event Transfer(address indexed from, address indexed to, uint256 amount);
    event DeductionProposed(address indexed landlord, uint256 amount, bytes32 reasonHash, uint256 proposedAt);
    event Disputed(address indexed tenant, uint256 disputedAt);
    event Finalized(uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event Resolved(address indexed mediator, uint256 amountToLandlord, uint256 totalRefundEntitlement);
    event TimeoutRefunded(uint256 totalRefundEntitlement);
    event FullRefundSettled(address indexed triggeredBy, uint256 totalRefundEntitlement);
    event RefundClaimed(address indexed tenant, uint256 amount);

    EscrowTestToken private token;
    RentPot private pot;
    DepositEscrow private escrow;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new EscrowTestToken();
        RentPot.RentParams memory params;
        params.token = address(token);
        params.rentAmount = 10_000;
        params.cycles = 1;
        params.period = 120;
        params.firstDue = block.timestamp + 120;
        params.grace = 30;
        params.cancelWindow = 30;
        params.refundAfter = 60;
        params.memberTarget = 3;
        params.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        params.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        params.depositAmount = 101;
        params.mediator = MEDIATOR;
        params.claimWindow = 30;
        params.disputeWindow = 20;
        params.mediatorTimeout = 40;
        pot = new RentPot(CREATOR, params);
        vm.prank(TENANT_ONE); pot.join(JOIN_CODE);
        vm.prank(TENANT_TWO); pot.join(JOIN_CODE);
        vm.prank(LANDLORD); pot.claimLandlord(LANDLORD_CODE);
        escrow = new DepositEscrow(address(pot));
    }

    function testDepositUsesRentPotSharesAndEmits() public {
        token.mint(CREATOR, 35);
        vm.prank(CREATOR); token.approve(address(escrow), 35);
        vm.expectEmit(true, true, false, true, address(token));
        emit Transfer(CREATOR, address(escrow), 35);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit DepositMade(CREATOR, 35);
        vm.prank(CREATOR); escrow.deposit();
        _deposit(TENANT_ONE);
        _deposit(TENANT_TWO);
        require(escrow.deposited(CREATOR) == pot.shareOf(CREATOR, 101), "creator remainder share");
        require(escrow.deposited(TENANT_ONE) == 33 && escrow.deposited(TENANT_TWO) == 33, "roommate shares");
        require(escrow.totalDeposited() == 101, "deposits sum exactly");
    }

    function testDepositAllowedAtLeaseEndAndRejectedOneSecondAfter() public {
        vm.warp(escrow.leaseEnd() - 1);
        _deposit(CREATOR);
        vm.warp(escrow.leaseEnd());
        _deposit(TENANT_ONE);
        vm.warp(escrow.leaseEnd() + 1);
        vm.expectRevert(DepositEscrow.DepositWindowClosed.selector);
        vm.prank(TENANT_TWO); escrow.deposit();
    }

    function testDepositRejectsDoubleCallAndNonmember() public {
        _deposit(CREATOR);
        vm.expectRevert(DepositEscrow.AlreadyDeposited.selector);
        vm.prank(CREATOR); escrow.deposit();
        vm.expectRevert(DepositEscrow.NotMember.selector);
        vm.prank(address(0xBAD)); escrow.deposit();
    }

    function testProposeOnlyLandlordAndOnlyAfterLeaseEnd() public {
        vm.expectRevert(DepositEscrow.Unauthorized.selector);
        vm.prank(TENANT_ONE); escrow.proposeDeduction(1, bytes32("repair"));
        _depositAll();
        vm.warp(escrow.leaseEnd() - 1);
        vm.expectRevert(DepositEscrow.LeaseNotEnded.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(1, bytes32("repair"));
    }

    function testProposalStartsOneSecondAfterLeaseEnd() public {
        _depositAll();
        vm.warp(escrow.leaseEnd());
        vm.expectRevert(DepositEscrow.LeaseNotEnded.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(2, bytes32("repair"));
        vm.warp(escrow.leaseEnd() + 1);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit DeductionProposed(LANDLORD, 2, bytes32("repair"), escrow.leaseEnd() + 1);
        vm.prank(LANDLORD); escrow.proposeDeduction(2, bytes32("repair"));
    }

    function testProposalAllowedAtClaimWindowEnd() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + pot.claimWindow());
        vm.prank(LANDLORD); escrow.proposeDeduction(2, bytes32("repair"));
        require(escrow.status() == DepositEscrow.Status.Proposed, "claim window end is inclusive");
    }

    function testProposalRejectedOneSecondAfterClaimWindow() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + pot.claimWindow() + 1);
        vm.expectRevert(DepositEscrow.ClaimWindowExpired.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(1, bytes32("repair"));
    }

    function testProposalRejectsIncompleteDepositsAndExcessAmount() public {
        _deposit(CREATOR);
        vm.warp(escrow.leaseEnd() + 1);
        vm.expectRevert(DepositEscrow.IncompleteTenantDeposits.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(1, bytes32("repair"));
    }

    function testProposalRejectsAmountAboveTotalDeposited() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + 1);
        vm.expectRevert(DepositEscrow.InvalidAmount.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(102, bytes32("repair"));
    }

    function testFullRefundForIncompleteDepositsAfterClaimWindow() public {
        _deposit(TENANT_ONE);
        vm.warp(escrow.leaseEnd() + pot.claimWindow() - 1);
        vm.expectRevert(DepositEscrow.ClaimWindowActive.selector);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
        vm.warp(escrow.leaseEnd() + pot.claimWindow());
        vm.expectRevert(DepositEscrow.ClaimWindowActive.selector);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
        vm.warp(escrow.leaseEnd() + pot.claimWindow() + 1);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit FullRefundSettled(TENANT_ONE, 33);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
        require(escrow.status() == DepositEscrow.Status.Settled, "settled full refund");
        require(escrow.refundEntitlement(TENANT_ONE) == 33, "actual depositor receives full amount");
        require(escrow.refundEntitlement(CREATOR) == 0, "non-depositor gets zero");
    }

    function testFullRefundWhenNoProposalAndDoubleCallReverts() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + pot.claimWindow() + 1);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
        require(escrow.totalRefundEntitlement() == 101, "all deposits refundable");
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
    }

    function testDisputeAllowedThroughBoundaryAndRejectedAfter() public {
        _propose(2);
        uint256 boundary = escrow.proposedAt() + pot.disputeWindow();
        vm.warp(boundary);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit Disputed(TENANT_ONE, boundary);
        vm.prank(TENANT_ONE); escrow.dispute();
        require(escrow.status() == DepositEscrow.Status.Disputed, "disputed status");
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        vm.prank(TENANT_TWO); escrow.dispute();
    }

    function testDisputeRejectedOneSecondAfterWindow() public {
        _propose(2);
        vm.warp(escrow.proposedAt() + pot.disputeWindow() + 1);
        vm.expectRevert(DepositEscrow.DisputeWindowExpired.selector);
        vm.prank(TENANT_ONE); escrow.dispute();
    }

    function testDisputeAcceptedOneSecondBeforeWindowEnd() public {
        _propose(2);
        vm.warp(escrow.proposedAt() + pot.disputeWindow() - 1);
        vm.prank(TENANT_ONE); escrow.dispute();
        require(escrow.status() == DepositEscrow.Status.Disputed, "dispute accepted before boundary");
    }

    function testDisputeRejectsNonTenantAndProposalCannotRepeat() public {
        _propose(2);
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        vm.prank(LANDLORD); escrow.proposeDeduction(1, bytes32("again"));
        vm.expectRevert(DepositEscrow.NotMember.selector);
        vm.prank(address(0xBAD)); escrow.dispute();
        vm.prank(TENANT_ONE); escrow.dispute();
    }

    function testFinalizeRequiresWindowAndPaysRoundedEntitlements() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + 1);
        vm.prank(LANDLORD); escrow.proposeDeduction(2, bytes32("repair"));
        uint256 boundary = escrow.proposedAt() + pot.disputeWindow();
        vm.warp(boundary - 1);
        vm.expectRevert(DepositEscrow.DisputeWindowActive.selector);
        escrow.finalize();
        vm.warp(boundary);
        vm.expectRevert(DepositEscrow.DisputeWindowActive.selector);
        escrow.finalize();
        vm.warp(boundary + 1);
        vm.expectEmit(false, false, false, true, address(escrow));
        emit Finalized(2, 99);
        uint256 landlordBefore = token.balanceOf(LANDLORD);
        escrow.finalize();
        require(token.balanceOf(LANDLORD) == landlordBefore + 2, "single landlord deduction payment");
        require(escrow.refundEntitlement(CREATOR) == 35, "creator receives rounding remainder");
        require(escrow.refundEntitlement(TENANT_ONE) == 32 && escrow.refundEntitlement(TENANT_TWO) == 32, "floored tenant entitlements");
        require(escrow.amountToLandlord() + escrow.totalRefundEntitlement() == escrow.totalDeposited(), "exact settlement conservation");

        uint256 beforeCreator = token.balanceOf(CREATOR);
        uint256 beforeOne = token.balanceOf(TENANT_ONE);
        uint256 beforeTwo = token.balanceOf(TENANT_TWO);
        vm.prank(CREATOR); escrow.claimRefund();
        vm.prank(TENANT_ONE); escrow.claimRefund();
        vm.prank(TENANT_TWO); escrow.claimRefund();
        require(token.balanceOf(CREATOR) == beforeCreator + 35, "creator pull");
        require(token.balanceOf(TENANT_ONE) == beforeOne + 32, "tenant one pull");
        require(token.balanceOf(TENANT_TWO) == beforeTwo + 32, "tenant two pull");
    }

    function testFinalizeAndRefundClaimsAreOneTime() public {
        _propose(0);
        vm.warp(escrow.proposedAt() + pot.disputeWindow() + 1);
        escrow.finalize();
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        escrow.finalize();
        vm.prank(CREATOR); escrow.claimRefund();
        vm.expectRevert(DepositEscrow.RefundAlreadyClaimed.selector);
        vm.prank(CREATOR); escrow.claimRefund();
    }

    function testResolveBoundaryWrongCallerExcessAndDoubleCall() public {
        _propose(1);
        vm.prank(TENANT_ONE); escrow.dispute();
        uint256 boundary = escrow.disputedAt() + pot.mediatorTimeout();
        vm.expectRevert(DepositEscrow.Unauthorized.selector);
        escrow.resolve(1);
        vm.expectRevert(DepositEscrow.InvalidAmount.selector);
        vm.prank(MEDIATOR); escrow.resolve(102);
        vm.warp(boundary - 1);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit Resolved(MEDIATOR, 1, 100);
        vm.prank(MEDIATOR); escrow.resolve(1);
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        vm.prank(MEDIATOR); escrow.resolve(1);
    }

    function testResolveRejectedAtMediatorTimeoutAndTimeoutRefundBoundary() public {
        _propose(1);
        vm.prank(TENANT_ONE); escrow.dispute();
        uint256 boundary = escrow.disputedAt() + pot.mediatorTimeout();
        vm.warp(boundary - 1);
        vm.expectRevert(DepositEscrow.MediatorTimeoutNotReached.selector);
        escrow.claimTimeoutRefund();
        vm.warp(boundary);
        vm.expectRevert(DepositEscrow.MediatorTimeoutExpired.selector);
        vm.prank(MEDIATOR); escrow.resolve(1);
        vm.expectEmit(false, false, false, true, address(escrow));
        emit TimeoutRefunded(101);
        escrow.claimTimeoutRefund();
        require(escrow.status() == DepositEscrow.Status.Settled, "timeout settles");
        require(escrow.amountToLandlord() == 0 && escrow.totalRefundEntitlement() == 101, "timeout full refund");
        vm.expectRevert(DepositEscrow.InvalidStatus.selector);
        escrow.claimTimeoutRefund();
    }

    function testTimeoutRefundWorksOneSecondAfterMediatorBoundary() public {
        _propose(1);
        vm.prank(TENANT_ONE); escrow.dispute();
        vm.warp(escrow.disputedAt() + pot.mediatorTimeout() + 1);
        escrow.claimTimeoutRefund();
        require(escrow.status() == DepositEscrow.Status.Settled, "timeout after boundary settles");
    }

    function testClaimRefundRejectsNonMember() public {
        _depositAll();
        vm.warp(escrow.leaseEnd() + pot.claimWindow() + 1);
        vm.prank(TENANT_ONE); escrow.claimFullRefund();
        vm.expectRevert(DepositEscrow.NotMember.selector);
        vm.prank(address(0xBAD)); escrow.claimRefund();
    }

    function _depositAll() private {
        _deposit(CREATOR);
        _deposit(TENANT_ONE);
        _deposit(TENANT_TWO);
    }

    function _deposit(address tenant) private {
        uint256 amount = pot.shareOf(tenant, pot.depositAmount());
        token.mint(tenant, amount);
        vm.prank(tenant); token.approve(address(escrow), amount);
        vm.prank(tenant); escrow.deposit();
    }

    function _propose(uint256 amount) private {
        _depositAll();
        vm.warp(escrow.leaseEnd() + 1);
        vm.prank(LANDLORD); escrow.proposeDeduction(amount, bytes32("repair"));
    }
}
