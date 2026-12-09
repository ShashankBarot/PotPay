// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PotFactory} from "../src/PotFactory.sol";
import {RentPot} from "../src/RentPot.sol";
import {DepositEscrow} from "../src/DepositEscrow.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface FactoryVm {
    function warp(uint256 timestamp) external;
    function prank(address sender) external;
    function expectRevert(bytes4 revertData) external;
}

contract FactoryTestToken is ERC20 {
    constructor() ERC20("Factory Test Token", "FTT") {}
}

contract PotFactoryTest {
    FactoryVm private constant vm = FactoryVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant CREATOR = address(0xA11CE);
    address private constant OTHER_CREATOR = address(0xA11CF);
    bytes32 private constant JOIN_CODE = bytes32(uint256(0x1234));
    bytes32 private constant LANDLORD_CODE = bytes32(uint256(0x5678));

    FactoryTestToken private token;
    PotFactory private factory;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new FactoryTestToken();
        factory = new PotFactory(address(token));
    }

    function testCreatesPotEscrowRegistersCreatorAndListsPot() public {
        vm.prank(CREATOR);
        (address potAddress, address escrowAddress) = factory.createRentPot(_params(address(token)));

        RentPot pot = RentPot(potAddress);
        DepositEscrow escrow = DepositEscrow(escrowAddress);
        require(potAddress != address(0) && escrowAddress != address(0), "deployed addresses");
        require(pot.isMember(CREATOR) && pot.members(0) == CREATOR, "creator is member one");
        require(address(pot.token()) == address(token), "fixed token passed to pot");
        require(address(escrow.rentPot()) == potAddress, "escrow points to pot");
        require(factory.escrowOf(potAddress) == escrowAddress, "escrow reverse lookup");
        require(factory.potCount() == 1 && factory.potAt(0) == potAddress, "indexed pot lookup");
        address[] memory creatorPots = factory.potsOf(CREATOR);
        address[] memory allPots = factory.allPots();
        require(creatorPots.length == 1 && creatorPots[0] == potAddress, "creator pot registry");
        require(allPots.length == 1 && allPots[0] == potAddress, "global pot registry");
    }

    function testRejectsWrongToken() public {
        FactoryTestToken otherToken = new FactoryTestToken();
        vm.expectRevert(PotFactory.WrongToken.selector);
        factory.createRentPot(_params(address(otherToken)));
    }

    function testPotCountAndPotAtTrackMultipleCreations() public {
        vm.prank(CREATOR);
        (address firstPot, address firstEscrow) = factory.createRentPot(_params(address(token)));
        vm.prank(OTHER_CREATOR);
        (address secondPot, address secondEscrow) = factory.createRentPot(_params(address(token)));

        require(firstPot != secondPot && firstEscrow != secondEscrow, "distinct deployments");
        require(factory.potCount() == 2, "two pots counted");
        require(factory.potAt(0) == firstPot && factory.potAt(1) == secondPot, "stable global order");
        require(factory.escrowOf(firstPot) == firstEscrow, "first escrow lookup");
        require(factory.escrowOf(secondPot) == secondEscrow, "second escrow lookup");
    }

    function testPotAtRejectsOutOfRangeIndex() public {
        vm.expectRevert(PotFactory.InvalidPotIndex.selector);
        factory.potAt(0);
    }

    function _params(address tokenAddress) private view returns (RentPot.RentParams memory p) {
        p.token = tokenAddress;
        p.rentAmount = 100;
        p.cycles = 2;
        p.period = 120;
        p.firstDue = block.timestamp + 120;
        p.grace = 30;
        p.cancelWindow = 30;
        p.refundAfter = 60;
        p.memberTarget = 2;
        p.joinCodeHash = keccak256(abi.encodePacked(JOIN_CODE));
        p.landlordCodeHash = keccak256(abi.encodePacked(LANDLORD_CODE));
        p.mediator = address(0xCAFE);
        p.claimWindow = 1;
        p.disputeWindow = 1;
        p.mediatorTimeout = 1;
    }
}
