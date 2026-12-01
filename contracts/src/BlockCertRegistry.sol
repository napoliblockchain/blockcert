// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title BlockCertRegistry
 * @notice Registro non-custodial per certificazioni hash documento.
 * @dev Funzione principale usata dal backend: certify(bytes32) -> selector 0x24c74c78.
 *      Compilato per EVM london (foundry.toml): niente PUSH0, compatibile con la chain POA TTS.
 */
contract BlockCertRegistry {
    error NotOwner();
    error NotPendingOwner();
    error InvalidAddress();
    error ContractPaused();
    error ZeroHash();
    error AlreadyCertified(bytes32 documentHash, address certifier);
    error EmptyBatch();
    error BatchTooLarge(uint256 maxBatchSize);
    error InvalidCertificationId(uint256 certificationId);
    error EtherNotAccepted();

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(address indexed account);
    event Unpaused(address indexed account);
    event DocumentCertified(
        bytes32 indexed documentHash,
        address indexed certifier,
        uint64 certifiedAt,
        uint256 indexed sequence
    );

    uint256 public constant MAX_BATCH_SIZE = 100;

    address private _owner;
    address private _pendingOwner;
    bool private _paused;

    uint256 public totalCertifications;
    mapping(address => uint256) public certificationsByAddress;
    mapping(bytes32 => uint256) public certifierCountByHash;
    mapping(bytes32 => mapping(address => uint64)) private _certifiedAt;
    mapping(bytes32 => mapping(address => uint256)) public certificationIdByHashAndCertifier;

    struct CertificationRecord {
        bytes32 documentHash;
        address certifier;
        uint64 certifiedAt;
    }

    mapping(uint256 => CertificationRecord) private _recordsById;

    modifier onlyOwner() {
        if (msg.sender != _owner) {
            revert NotOwner();
        }
        _;
    }

    modifier whenNotPaused() {
        if (_paused) {
            revert ContractPaused();
        }
        _;
    }

    constructor(address initialOwner) {
        if (initialOwner == address(0)) {
            revert InvalidAddress();
        }
        _owner = initialOwner;
        emit OwnershipTransferred(address(0), initialOwner);
    }

    function owner() external view returns (address) {
        return _owner;
    }

    function pendingOwner() external view returns (address) {
        return _pendingOwner;
    }

    function paused() external view returns (bool) {
        return _paused;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) {
            revert InvalidAddress();
        }
        _pendingOwner = newOwner;
        emit OwnershipTransferStarted(_owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != _pendingOwner || _pendingOwner == address(0)) {
            revert NotPendingOwner();
        }
        address previous = _owner;
        // OwnershipTransferred is emitted below, after the pending owner is cleared.
        // forge-lint: disable-next-line(missing-events-access-control)
        _owner = _pendingOwner;
        _pendingOwner = address(0);
        emit OwnershipTransferred(previous, _owner);
    }

    function pause() external onlyOwner {
        if (!_paused) {
            _paused = true;
            emit Paused(msg.sender);
        }
    }

    function unpause() external onlyOwner {
        if (_paused) {
            _paused = false;
            emit Unpaused(msg.sender);
        }
    }

    /**
     * @notice Certifica un hash documento per il chiamante.
     * @param documentHash Hash SHA-256 del documento, castato a bytes32.
     */
    function certify(bytes32 documentHash) external whenNotPaused returns (uint64 certifiedAt_) {
        certifiedAt_ = _certify(msg.sender, documentHash);
    }

    /**
     * @notice Certificazione batch opzionale.
     * @dev Reverte se uno qualunque dei documenti e' gia' certificato da msg.sender.
     */
    function certifyBatch(bytes32[] calldata documentHashes) external whenNotPaused returns (uint256 added) {
        uint256 length = documentHashes.length;
        if (length == 0) {
            revert EmptyBatch();
        }
        if (length > MAX_BATCH_SIZE) {
            revert BatchTooLarge(MAX_BATCH_SIZE);
        }

        for (uint256 i = 0; i < length; ) {
            _certify(msg.sender, documentHashes[i]);
            unchecked {
                ++added;
                ++i;
            }
        }
    }

    function isCertified(bytes32 documentHash, address certifier) public view returns (bool) {
        return _certifiedAt[documentHash][certifier] != 0;
    }

    function certifiedAt(bytes32 documentHash, address certifier) external view returns (uint64) {
        return _certifiedAt[documentHash][certifier];
    }

    /**
     * @notice Restituisce il record certificazione per ID on-chain (sequenziale).
     */
    function getCertificationById(
        uint256 certificationId
    ) external view returns (bytes32 documentHash, address certifier, uint64 certifiedAt_) {
        CertificationRecord memory record = _recordsById[certificationId];
        if (record.certifier == address(0)) {
            revert InvalidCertificationId(certificationId);
        }
        return (record.documentHash, record.certifier, record.certifiedAt);
    }

    function getHashByCertificationId(uint256 certificationId) external view returns (bytes32 documentHash) {
        CertificationRecord memory record = _recordsById[certificationId];
        if (record.certifier == address(0)) {
            revert InvalidCertificationId(certificationId);
        }
        return record.documentHash;
    }

    function _certify(address certifier, bytes32 documentHash) internal returns (uint64 timestamp) {
        // Reverting inside certifyBatch's loop is intended: a batch is all-or-nothing.
        if (documentHash == bytes32(0)) {
            // forge-lint: disable-next-line(require-revert-in-loop)
            revert ZeroHash();
        }
        if (_certifiedAt[documentHash][certifier] != 0) {
            // forge-lint: disable-next-line(require-revert-in-loop)
            revert AlreadyCertified(documentHash, certifier);
        }

        // casting to 'uint64' is safe because unix seconds fit in uint64 for ~584 billion years
        // forge-lint: disable-next-line(unsafe-typecast)
        timestamp = uint64(block.timestamp);
        _certifiedAt[documentHash][certifier] = timestamp;

        totalCertifications += 1;
        uint256 certificationId = totalCertifications;
        certificationsByAddress[certifier] += 1;
        certifierCountByHash[documentHash] += 1;
        certificationIdByHashAndCertifier[documentHash][certifier] = certificationId;
        _recordsById[certificationId] = CertificationRecord({
            documentHash: documentHash,
            certifier: certifier,
            certifiedAt: timestamp
        });

        emit DocumentCertified(documentHash, certifier, timestamp, certificationId);
    }

    receive() external payable {
        revert EtherNotAccepted();
    }

    fallback() external payable {
        revert EtherNotAccepted();
    }
}
