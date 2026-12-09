// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MockUSDC} from "../src/MockUSDC.sol";
import {PotFactory} from "../src/PotFactory.sol";

interface DeployVm {
    function envUint(string calldata name) external returns (uint256 value);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
    function serializeAddress(string calldata objectKey, string calldata valueKey, address value)
        external
        returns (string memory json);
    function writeJson(string calldata json, string calldata path) external;
}

/// @notice Deploys the test token and factory, then records their addresses.
contract Deploy {
    DeployVm private constant vm = DeployVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external {
        uint256 deployerPrivateKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerPrivateKey);
        MockUSDC mockUSDC = new MockUSDC();
        PotFactory potFactory = new PotFactory(address(mockUSDC));
        vm.stopBroadcast();

        string memory objectKey = "deployments";
        vm.serializeAddress(objectKey, "mockUSDC", address(mockUSDC));
        string memory json = vm.serializeAddress(objectKey, "potFactory", address(potFactory));
        vm.writeJson(json, "deployments.json");
    }
}
