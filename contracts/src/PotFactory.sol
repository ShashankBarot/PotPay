// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RentPot} from "./RentPot.sol";
import {DepositEscrow} from "./DepositEscrow.sol";

/// @notice Deploys RentPot and its associated DepositEscrow.
contract PotFactory {
    address public immutable allowedToken;

    mapping(address account => address[] pots) private _potsOf;
    mapping(address pot => address escrow) public escrowOf;
    address[] private _allPots;

    error InvalidRentParams();
    error InvalidPotIndex();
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
        escrowOf[pot] = escrow;
        emit PotCreated(msg.sender, pot, escrow);
    }

    function potsOf(address account) external view returns (address[] memory pots) {
        return _potsOf[account];
    }

    function allPots() external view returns (address[] memory pots) {
        return _allPots;
    }

    function potCount() external view returns (uint256 count) {
        return _allPots.length;
    }

    function potAt(uint256 index) external view returns (address pot) {
        if (index >= _allPots.length) revert InvalidPotIndex();
        return _allPots[index];
    }
}
