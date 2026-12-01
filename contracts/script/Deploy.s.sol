// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {BlockCertRegistry} from "../src/BlockCertRegistry.sol";

/**
 * Deploys BlockCertRegistry.
 *
 * Owner: REGISTRY_OWNER env var (use a multisig in production).
 * Signer: passed on the command line, never stored in the repository
 *   (encrypted keystore: --account <name>; local dev chains only: --private-key).
 * Zero-gas chains (Besu QBFT): add --legacy --with-gas-price 0.
 */
contract Deploy is Script {
    function run() external returns (BlockCertRegistry registry) {
        address registryOwner = vm.envAddress("REGISTRY_OWNER");

        vm.startBroadcast();
        registry = new BlockCertRegistry(registryOwner);
        vm.stopBroadcast();

        console.log("chainId", block.chainid);
        console.log("registry", address(registry));
        console.log("owner", registry.owner());
    }
}
