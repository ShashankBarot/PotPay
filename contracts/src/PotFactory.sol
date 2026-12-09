// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "./RentPot.sol";
import {DepositEscrow} from "./DepositEscrow.sol";

/// @notice Deploys RentPot and its associated DepositEscrow.
contract PotFactory {
    address public immutable allowedToken;

    mapping(address account => address[] pots) private _potsOf;
    address[] private _allPots;

    error InvalidRentParams();
    error WrongToken();

    event PotCreated(address indexed creator, address indexed pot, address indexed escrow);

    constructor(address token_) {
        if (token_ == address(0)) revert InvalidRentParams();
        allowedToken = token_;
    }

    function createRentPot(RentPot.RentParams calldata params)
        external
        returns (address pot, address escrow)
    {
        if (params.token != allowedToken) revert WrongToken();

        RentPot deployedPot = new RentPot(msg.sender, params);
        DepositEscrow deployedEscrow = new DepositEscrow(address(deployedPot));
        pot = address(deployedPot);
        escrow = address(deployedEscrow);
        _allPots.push(pot);
        _potsOf[msg.sender].push(pot);
        emit PotCreated(msg.sender, pot, escrow);
    }

    function potsOf(address account) external view returns (address[] memory pots) {
        return _potsOf[account];
    }

    function allPots() external view returns (address[] memory pots) {
        return _allPots;
    }
}
