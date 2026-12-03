// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Offer, Ranking} from "../Types.sol";
import {Store, Room, Status, IBindrEvents} from "./Base.sol";

/// @notice The award rules. Returns every rule an award breaks as a bit set (0 = valid),
///         so the dashboard can explain all reasons, not just the first.
library RuleBits {
    uint256 constant NOT_BUYER = 1 << 0;
    uint256 constant ROOM_CLOSED = 1 << 1;
    uint256 constant PAST_DEADLINE = 1 << 2;
    uint256 constant NOT_PROVIDERS_SIGNED_OFFER = 1 << 3;
    uint256 constant OTHER_ROOMS_RANKING = 1 << 4;
    uint256 constant NOT_ADMITTED = 1 << 5;
    uint256 constant WRONG_PAYOUT = 1 << 6;
    uint256 constant OVER_MAX_PRICE = 1 << 7;
    uint256 constant UNDER_MIN_PRICE = 1 << 8;
    uint256 constant TOO_SLOW = 1 << 9;
    uint256 constant OFFER_EXPIRED = 1 << 10;
    uint256 constant OFFER_CANCELLED = 1 << 11;
    uint256 constant RANKING_LACKS_QUORUM = 1 << 12;
    uint256 constant NOT_TOP_RANKED = 1 << 13;
}

contract Rules is IBindrEvents {
    function failedRules(
        address caller,
        Offer calldata o,
        bytes calldata offerSig,
        Ranking calldata rk,
        address[] calldata ranked,
        bytes[] calldata rankSigs
    ) external view returns (uint256 f) {
        Store.S storage st = Store.s();
        Room storage r = st.room[o.roomId];

        if (caller != r.cfg.buyer) f |= RuleBits.NOT_BUYER;
        if (r.status != Status.Open) f |= RuleBits.ROOM_CLOSED;
        if (block.timestamp > r.cfg.negotiationEnds) f |= RuleBits.PAST_DEADLINE;
        if (st.sigs.offerSigner(address(this), o, offerSig) != o.provider) f |= RuleBits.NOT_PROVIDERS_SIGNED_OFFER;
        if (rk.roomId != o.roomId) f |= RuleBits.OTHER_ROOMS_RANKING;

        address bound = st.payout[o.roomId][o.provider];
        if (bound == address(0)) f |= RuleBits.NOT_ADMITTED;
        else if (bound != o.payout) f |= RuleBits.WRONG_PAYOUT;

        if (o.price > r.cfg.maxPrice) f |= RuleBits.OVER_MAX_PRICE;
        if (o.price < r.cfg.minPrice) f |= RuleBits.UNDER_MIN_PRICE;
        if (o.deliverySeconds > r.cfg.maxDeliverySeconds) f |= RuleBits.TOO_SLOW;
        if (o.expiry < block.timestamp) f |= RuleBits.OFFER_EXPIRED;
        if (o.nonce < st.nonceFloor[o.roomId][o.provider]) f |= RuleBits.OFFER_CANCELLED;

        if (keccak256(abi.encode(ranked)) != rk.rankingHash || _quorum(st, rk, rankSigs) < r.cfg.rankQuorum) {
            f |= RuleBits.RANKING_LACKS_QUORUM;
        }
        if (!_isTop(ranked, o.provider, r.cfg.topN)) f |= RuleBits.NOT_TOP_RANKED;
    }

    /// Distinct ranking-role signers over the score table.
    function _quorum(Store.S storage st, Ranking calldata rk, bytes[] calldata sigs) private view returns (uint256 n) {
        address[] memory who = st.sigs.rankingSigners(address(this), rk, sigs);
        for (uint256 i; i < who.length; ++i) {
            if (st.role[rk.roomId][who[i]] != 1) continue;
            bool seen;
            for (uint256 j; j < i && !seen; ++j) seen = who[j] == who[i];
            if (!seen) ++n;
        }
    }

    function _isTop(address[] calldata ranked, address p, uint8 topN) private pure returns (bool) {
        uint256 n = ranked.length < topN ? ranked.length : topN;
        for (uint256 i; i < n; ++i) if (ranked[i] == p) return true;
        return false;
    }
}
