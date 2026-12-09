// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "./RentPot.sol";

/// @notice Factory for RentPot and DepositEscrow instances. Function bodies are intentionally unimplemented.
contract PotFactory {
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

    mapping(address account => address[] pots) private _potsOf;

    error InvalidRentParams();

    event PotCreated(address indexed creator, address indexed pot, address indexed escrow);

    function createRentPot(RentParams calldata params)
        external
        returns (address pot, address escrow)
    {}

    function potsOf(address account) external view returns (address[] memory pots) {}
}
