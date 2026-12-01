// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {BlockCertRegistry} from "../src/BlockCertRegistry.sol";

contract BlockCertRegistryTest is Test {
    BlockCertRegistry internal registry;

    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal mallory = makeAddr("mallory");

    bytes32 internal constant HASH_A = keccak256("document A");
    bytes32 internal constant HASH_B = keccak256("document B");

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(address indexed account);
    event Unpaused(address indexed account);
    event DocumentCertified(
        bytes32 indexed documentHash, address indexed certifier, uint64 certifiedAt, uint256 indexed sequence
    );

    function setUp() public {
        vm.warp(1_800_000_000);
        registry = new BlockCertRegistry(owner);
    }

    // ---------------------------------------------------------------- ABI used by the Worker

    function test_SelectorsMatchWorkerAbi() public pure {
        assertEq(BlockCertRegistry.certify.selector, bytes4(0x24c74c78));
        assertEq(BlockCertRegistry.isCertified.selector, bytes4(0xf05f103e));
        assertEq(BlockCertRegistry.certifiedAt.selector, bytes4(0x8fedfc77));
        assertEq(bytes4(keccak256("certificationIdByHashAndCertifier(bytes32,address)")), bytes4(0xa5e5fe4d));
    }

    // ---------------------------------------------------------------- constructor

    function test_ConstructorSetsOwner() public {
        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferred(address(0), owner);
        BlockCertRegistry fresh = new BlockCertRegistry(owner);
        assertEq(fresh.owner(), owner);
        assertEq(fresh.pendingOwner(), address(0));
        assertFalse(fresh.paused());
    }

    function test_ConstructorRejectsZeroOwner() public {
        vm.expectRevert(BlockCertRegistry.InvalidAddress.selector);
        new BlockCertRegistry(address(0));
    }

    // ---------------------------------------------------------------- certify

    function test_CertifyStoresRecord() public {
        vm.expectEmit(true, true, true, true);
        emit DocumentCertified(HASH_A, alice, uint64(block.timestamp), 1);

        vm.prank(alice);
        uint64 at = registry.certify(HASH_A);

        assertEq(at, uint64(block.timestamp));
        assertTrue(registry.isCertified(HASH_A, alice));
        assertFalse(registry.isCertified(HASH_A, bob));
        assertEq(registry.certifiedAt(HASH_A, alice), uint64(block.timestamp));
        assertEq(registry.totalCertifications(), 1);
        assertEq(registry.certificationsByAddress(alice), 1);
        assertEq(registry.certifierCountByHash(HASH_A), 1);
        assertEq(registry.certificationIdByHashAndCertifier(HASH_A, alice), 1);

        (bytes32 documentHash, address certifier, uint64 certifiedAt_) = registry.getCertificationById(1);
        assertEq(documentHash, HASH_A);
        assertEq(certifier, alice);
        assertEq(certifiedAt_, uint64(block.timestamp));
        assertEq(registry.getHashByCertificationId(1), HASH_A);
    }

    function test_CertifyRejectsZeroHash() public {
        vm.prank(alice);
        vm.expectRevert(BlockCertRegistry.ZeroHash.selector);
        registry.certify(bytes32(0));
    }

    function test_CertifyRejectsDuplicateForSameCertifier() public {
        vm.startPrank(alice);
        registry.certify(HASH_A);
        vm.expectRevert(abi.encodeWithSelector(BlockCertRegistry.AlreadyCertified.selector, HASH_A, alice));
        registry.certify(HASH_A);
        vm.stopPrank();
    }

    function test_SameHashByDifferentCertifiers() public {
        vm.prank(alice);
        registry.certify(HASH_A);
        vm.warp(block.timestamp + 60);
        vm.prank(bob);
        registry.certify(HASH_A);

        assertEq(registry.certifierCountByHash(HASH_A), 2);
        assertEq(registry.certificationIdByHashAndCertifier(HASH_A, alice), 1);
        assertEq(registry.certificationIdByHashAndCertifier(HASH_A, bob), 2);
        assertEq(registry.certifiedAt(HASH_A, bob) - registry.certifiedAt(HASH_A, alice), 60);
    }

    function test_UnknownCertificationIdReverts() public {
        vm.expectRevert(abi.encodeWithSelector(BlockCertRegistry.InvalidCertificationId.selector, 0));
        registry.getCertificationById(0);
        vm.expectRevert(abi.encodeWithSelector(BlockCertRegistry.InvalidCertificationId.selector, 7));
        registry.getHashByCertificationId(7);
    }

    function test_UncertifiedLookupsReturnZero() public view {
        assertFalse(registry.isCertified(HASH_A, alice));
        assertEq(registry.certifiedAt(HASH_A, alice), 0);
        assertEq(registry.certificationIdByHashAndCertifier(HASH_A, alice), 0);
    }

    // ---------------------------------------------------------------- certifyBatch

    function test_BatchCertifiesAll() public {
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = HASH_A;
        hashes[1] = HASH_B;

        vm.prank(alice);
        assertEq(registry.certifyBatch(hashes), 2);
        assertTrue(registry.isCertified(HASH_A, alice));
        assertTrue(registry.isCertified(HASH_B, alice));
        assertEq(registry.certificationsByAddress(alice), 2);
    }

    function test_BatchRejectsEmpty() public {
        vm.prank(alice);
        vm.expectRevert(BlockCertRegistry.EmptyBatch.selector);
        registry.certifyBatch(new bytes32[](0));
    }

    function test_BatchAcceptsMaxSize() public {
        bytes32[] memory hashes = _distinctHashes(registry.MAX_BATCH_SIZE());
        vm.prank(alice);
        assertEq(registry.certifyBatch(hashes), 100);
    }

    function test_BatchRejectsOversize() public {
        bytes32[] memory hashes = _distinctHashes(101);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BlockCertRegistry.BatchTooLarge.selector, 100));
        registry.certifyBatch(hashes);
    }

    function test_BatchIsAllOrNothing() public {
        bytes32[] memory hashes = new bytes32[](3);
        hashes[0] = HASH_A;
        hashes[1] = HASH_B;
        hashes[2] = HASH_A; // duplicate inside the batch

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BlockCertRegistry.AlreadyCertified.selector, HASH_A, alice));
        registry.certifyBatch(hashes);

        assertFalse(registry.isCertified(HASH_A, alice));
        assertFalse(registry.isCertified(HASH_B, alice));
        assertEq(registry.totalCertifications(), 0);
    }

    function test_BatchRejectsZeroHash() public {
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = HASH_A;
        vm.prank(alice);
        vm.expectRevert(BlockCertRegistry.ZeroHash.selector);
        registry.certifyBatch(hashes);
    }

    // ---------------------------------------------------------------- pause

    function test_PauseBlocksCertification() public {
        vm.expectEmit(true, false, false, false);
        emit Paused(owner);
        vm.prank(owner);
        registry.pause();
        assertTrue(registry.paused());

        vm.startPrank(alice);
        vm.expectRevert(BlockCertRegistry.ContractPaused.selector);
        registry.certify(HASH_A);
        bytes32[] memory hashes = new bytes32[](1);
        hashes[0] = HASH_A;
        vm.expectRevert(BlockCertRegistry.ContractPaused.selector);
        registry.certifyBatch(hashes);
        vm.stopPrank();

        vm.expectEmit(true, false, false, false);
        emit Unpaused(owner);
        vm.prank(owner);
        registry.unpause();

        vm.prank(alice);
        registry.certify(HASH_A);
        assertTrue(registry.isCertified(HASH_A, alice));
    }

    function test_PauseIsIdempotent() public {
        vm.startPrank(owner);
        registry.pause();
        vm.recordLogs();
        registry.pause();
        assertEq(vm.getRecordedLogs().length, 0);
        registry.unpause();
        vm.recordLogs();
        registry.unpause();
        assertEq(vm.getRecordedLogs().length, 0);
        vm.stopPrank();
    }

    function test_OnlyOwnerCanPause() public {
        vm.startPrank(mallory);
        vm.expectRevert(BlockCertRegistry.NotOwner.selector);
        registry.pause();
        vm.expectRevert(BlockCertRegistry.NotOwner.selector);
        registry.unpause();
        vm.stopPrank();
    }

    function test_LookupsWorkWhilePaused() public {
        vm.prank(alice);
        registry.certify(HASH_A);
        vm.prank(owner);
        registry.pause();
        assertTrue(registry.isCertified(HASH_A, alice));
        assertEq(registry.getHashByCertificationId(1), HASH_A);
    }

    // ---------------------------------------------------------------- ownership

    function test_TwoStepOwnershipTransfer() public {
        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferStarted(owner, bob);
        vm.prank(owner);
        registry.transferOwnership(bob);
        assertEq(registry.owner(), owner);
        assertEq(registry.pendingOwner(), bob);

        vm.prank(mallory);
        vm.expectRevert(BlockCertRegistry.NotPendingOwner.selector);
        registry.acceptOwnership();

        vm.expectEmit(true, true, false, false);
        emit OwnershipTransferred(owner, bob);
        vm.prank(bob);
        registry.acceptOwnership();
        assertEq(registry.owner(), bob);
        assertEq(registry.pendingOwner(), address(0));

        vm.prank(owner);
        vm.expectRevert(BlockCertRegistry.NotOwner.selector);
        registry.pause();
        vm.prank(bob);
        registry.pause();
    }

    function test_TransferOwnershipGuards() public {
        vm.prank(mallory);
        vm.expectRevert(BlockCertRegistry.NotOwner.selector);
        registry.transferOwnership(mallory);

        vm.prank(owner);
        vm.expectRevert(BlockCertRegistry.InvalidAddress.selector);
        registry.transferOwnership(address(0));
    }

    function test_AcceptWithoutPendingReverts() public {
        vm.prank(mallory);
        vm.expectRevert(BlockCertRegistry.NotPendingOwner.selector);
        registry.acceptOwnership();
        vm.prank(address(0));
        vm.expectRevert(BlockCertRegistry.NotPendingOwner.selector);
        registry.acceptOwnership();
    }

    // ---------------------------------------------------------------- ether

    function test_RejectsEther() public {
        vm.deal(alice, 1 ether);
        vm.startPrank(alice);
        (bool okPlain,) = address(registry).call{value: 1 wei}("");
        assertFalse(okPlain);
        (bool okData,) = address(registry).call{value: 1 wei}(hex"deadbeef");
        assertFalse(okData);
        (bool okNoValue,) = address(registry).call(hex"deadbeef");
        assertFalse(okNoValue);
        vm.stopPrank();
        assertEq(address(registry).balance, 0);
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_CertifyAnyNonZeroHash(address certifier, bytes32 documentHash) public {
        vm.assume(certifier != address(0) && documentHash != bytes32(0));
        vm.prank(certifier);
        registry.certify(documentHash);
        assertTrue(registry.isCertified(documentHash, certifier));
        assertEq(registry.getHashByCertificationId(registry.certificationIdByHashAndCertifier(documentHash, certifier)), documentHash);
    }

    function testFuzz_IdsAreSequential(uint8 count) public {
        vm.assume(count > 0);
        for (uint256 i = 1; i <= count; i++) {
            vm.prank(alice);
            registry.certify(bytes32(i));
            assertEq(registry.certificationIdByHashAndCertifier(bytes32(i), alice), i);
        }
        assertEq(registry.totalCertifications(), count);
    }

    // ---------------------------------------------------------------- helpers

    function _distinctHashes(uint256 n) internal pure returns (bytes32[] memory hashes) {
        hashes = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            hashes[i] = keccak256(abi.encode(i));
        }
    }
}
