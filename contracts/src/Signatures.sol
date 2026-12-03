// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Admission, Offer, Ranking} from "./Types.sol";

/// @title Signatures
/// @notice Stateless EIP-712 hashing and ECDSA recovery for Bindr.
/// @dev Separate contract so the Room logic stays under Tachi's per-transaction gas cap.
///      The domain's verifyingContract is the router passed in, not this contract.
contract Signatures {
    bytes32 constant DOMAIN = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant ADMISSION = keccak256(
        "Admission(uint256 roomId,address provider,address payout,uint256 agentId,uint256 ethBlock,bytes32 recordsHash,uint64 expiry)"
    );
    bytes32 public constant OFFER = keccak256(
        "Offer(uint256 roomId,address provider,address payout,uint96 price,uint32 deliverySeconds,bytes32 termsHash,uint64 nonce,uint64 expiry)"
    );
    bytes32 public constant RANKING = keccak256("Ranking(uint256 roomId,bytes32 rankingHash,bytes32 scoresHash)");
    uint256 constant HALF_ORDER = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    function separator(address router) public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN, keccak256("Bindr"), keccak256("1"), block.chainid, router));
    }

    function hashAdmission(address router, Admission calldata a) public view returns (bytes32) {
        return _typed(router, keccak256(abi.encode(ADMISSION, a)));
    }

    function hashOffer(address router, Offer calldata o) public view returns (bytes32) {
        return _typed(router, keccak256(abi.encode(OFFER, o)));
    }

    function hashRanking(address router, Ranking calldata r) public view returns (bytes32) {
        return _typed(router, keccak256(abi.encode(RANKING, r)));
    }

    function admissionSigner(address router, Admission calldata a, bytes calldata sig) external view returns (address) {
        return signer(hashAdmission(router, a), sig);
    }

    function offerSigner(address router, Offer calldata o, bytes calldata sig) external view returns (address) {
        return signer(hashOffer(router, o), sig);
    }

    function rankingSigners(address router, Ranking calldata r, bytes[] calldata sigs)
        external
        view
        returns (address[] memory out)
    {
        bytes32 h = hashRanking(router, r);
        out = new address[](sigs.length);
        for (uint256 i; i < sigs.length; ++i) out[i] = signer(h, sigs[i]);
    }

    /// @notice ECDSA recovery of a 65-byte r||s||v signature. Returns address(0) if malformed.
    function signer(bytes32 h, bytes calldata sig) public pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (uint256(s) > HALF_ORDER || (v != 27 && v != 28)) return address(0);
        return ecrecover(h, v, r, s);
    }

    function _typed(address router, bytes32 structHash) private view returns (bytes32) {
        return keccak256(abi.encodePacked(hex"1901", separator(router), structHash));
    }
}
