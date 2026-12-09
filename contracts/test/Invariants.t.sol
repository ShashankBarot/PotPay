// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "../src/RentPot.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface InvariantVm {
    function warp(uint256 timestamp) external;
    function prank(address sender) external;
}

contract InvariantToken is ERC20 {
    constructor() ERC20("Invariant USD", "iUSD") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract RentPotHandler {
    InvariantVm private constant vm = InvariantVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));

    RentPot public immutable pot;
    InvariantToken public immutable token;
    address[3] public immutableMembers;

    mapping(uint256 cycle => mapping(address member => uint256 amount)) public totalContributed;
    mapping(uint256 cycle => mapping(address member => uint256 amount)) public totalWithdrawn;

    constructor(RentPot pot_, InvariantToken token_, address creator, address memberOne, address memberTwo) {
        pot = pot_;
        token = token_;
        immutableMembers = [creator, memberOne, memberTwo];
    }

    function join(uint8 index) external {
        address candidate = address(uint160(0x1000 + (index % 8)));
        vm.prank(candidate);
        try pot.join(JOIN_CODE) { } catch { }
    }

    function contribute(uint8 index, uint96 rawAmount) external {
        address member = immutableMembers[index % 3];
        uint256 cycle = pot.settledCycles();
        if (cycle >= pot.cycles()) return;
        uint256 amount = uint256(rawAmount) % (pot.rentAmount() + 1);
        vm.prank(member);
        try pot.contribute(amount) {
            totalContributed[cycle][member] += amount;
        } catch { }
    }

    function withdraw(uint8 index, uint96 rawAmount) external {
        address member = immutableMembers[index % 3];
        uint256 cycle = pot.settledCycles();
        if (cycle >= pot.cycles()) return;
        uint256 amount = uint256(rawAmount) % (pot.rentAmount() + 1);
        vm.prank(member);
        try pot.withdraw(amount) {
            totalWithdrawn[cycle][member] += amount;
        } catch { }
    }

    function release(uint8 rawCycle) external {
        try pot.release(uint256(rawCycle) % pot.cycles()) { } catch { }
    }

    function markFailed(uint8 rawCycle) external {
        try pot.markFailed(uint256(rawCycle) % pot.cycles()) { } catch { }
    }

    function claimRefund(uint8 index, uint8 rawCycle) external {
        address member = immutableMembers[index % 3];
        vm.prank(member);
        try pot.claimRefund(uint256(rawCycle) % pot.cycles()) { } catch { }
    }

    function warp(uint32 rawDelta) external {
        uint256 delta = uint256(rawDelta) % 500;
        vm.warp(block.timestamp + delta);
    }
}

contract RentPotInvariantTest {
    InvariantVm private constant vm = InvariantVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant MEMBER_ONE = address(0xB0B);
    address private constant MEMBER_TWO = address(0xB0C);
    address private constant LANDLORD = address(0xD00D);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    InvariantToken private token;
    RentPot private pot;
    RentPotHandler private handler;
    address[] private _targets;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new InvariantToken();
        RentPot.RentParams memory p;
        p.token = address(token);
        p.rentAmount = 1_000;
        p.cycles = 3;
        p.period = 120;
        p.firstDue = block.timestamp + 120;
        p.grace = 30;
        p.cancelWindow = 30;
        p.refundAfter = 60;
        p.memberTarget = 3;
        p.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        p.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        p.mediator = address(0xCAFE);
        p.claimWindow = 30;
        p.disputeWindow = 20;
        p.mediatorTimeout = 40;
        pot = new RentPot(CREATOR, p);
        vm.prank(MEMBER_ONE); pot.join(JOIN_CODE);
        vm.prank(MEMBER_TWO); pot.join(JOIN_CODE);
        vm.prank(LANDLORD); pot.claimLandlord(LANDLORD_CODE);

        handler = new RentPotHandler(pot, token, CREATOR, MEMBER_ONE, MEMBER_TWO);
        address[3] memory members = [CREATOR, MEMBER_ONE, MEMBER_TWO];
        for (uint256 i; i < members.length; ++i) {
            token.mint(members[i], 1_000_000);
            vm.prank(members[i]); token.approve(address(pot), type(uint256).max);
        }
        _targets.push(address(handler));
    }

    function targetContracts() external view returns (address[] memory) { return _targets; }

    function invariant_potBalanceMatchesUnreleasedLedgers() public view {
        uint256 expectedBalance;
        for (uint256 cycle; cycle < pot.cycles(); ++cycle) {
            if (pot.cycleStatus(cycle) != RentPot.CycleStatus.Released) {
                expectedBalance += pot.cycleTotal(cycle) - pot.cycleRefundedTotal(cycle);
            }
        }
        require(token.balanceOf(address(pot)) == expectedBalance, "pot ledger balance invariant");
    }

    function invariant_memberSharesSumToRent() public view {
        uint256 shares;
        for (uint256 i; i < pot.memberCount(); ++i) shares += pot.shareOf(pot.members(i), pot.rentAmount());
        require(shares == pot.rentAmount(), "shares sum to rent");
    }

    function invariant_memberWithdrawalsAndRefundsDoNotExceedContributions() public view {
        for (uint256 cycle; cycle < pot.cycles(); ++cycle) {
            for (uint256 i; i < pot.memberCount(); ++i) {
                address member = pot.members(i);
                uint256 returnedAmount = handler.totalWithdrawn(cycle, member)
                    + pot.refunded(cycle, member) + pot.contributed(cycle, member);
                require(returnedAmount <= handler.totalContributed(cycle, member), "member receives at most contributed");
            }
        }
    }

    function invariant_landlordGetsExactlyRentForReleasedCycles() public view {
        uint256 releasedCount;
        for (uint256 cycle; cycle < pot.cycles(); ++cycle) {
            if (pot.cycleStatus(cycle) == RentPot.CycleStatus.Released) ++releasedCount;
        }
        require(token.balanceOf(LANDLORD) == releasedCount * pot.rentAmount(), "exact landlord payout per release");
    }
}
