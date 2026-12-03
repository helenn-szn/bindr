// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Signed messages are EIP-712 typed data bound to this chain and the Bindr router.

/// Coordinator's attestation that a provider passed the Room's ENS and reputation checks.
struct Admission {
    uint256 roomId;
    address provider;    // agent account (the address in its ENS records)
    address payout;      // where the Room may pay it
    uint256 agentId;     // AgentRegistry id (linked from ENS via ENSIP-25)
    uint256 ethBlock;    // Ethereum block the ENS records were read at
    bytes32 recordsHash; // hash of the resolved records, for public audit
    uint64 expiry;
}

/// A provider's signed offer.
struct Offer {
    uint256 roomId;
    address provider;
    address payout;
    uint96 price;
    uint32 deliverySeconds;
    bytes32 termsHash;   // scope, methodology and any extras that count toward the score
    uint64 nonce;
    uint64 expiry;
}

/// Score table signed by the ranking role. rankingHash = keccak256(abi.encode(address[] best-first)).
struct Ranking {
    uint256 roomId;
    bytes32 rankingHash;
    bytes32 scoresHash;  // full score breakdown, published off-chain
}

/// Rules fixed when a Room opens.
struct RoomConfig {
    address buyer;           // procurement agent allowed to award
    address token;           // escrow token
    address refundTo;        // DAO treasury / multisig
    address attester;        // coordinator trusted for admissions
    uint96 minPrice;
    uint96 maxPrice;
    uint32 maxDeliverySeconds;
    uint32 evaluationSeconds;
    uint64 negotiationEnds;
    uint8 topN;
    uint8 rankQuorum;        // ranking signatures required
    uint8 deliveryQuorum;    // delivery approvals required
    bytes32 policyHash;      // template version + weights + DAO vote reference
}
