// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Offer, Ranking} from "../Types.sol";
import {Store, Room, Status, IBindrEvents} from "./Base.sol";

interface IRules {
    function failedRules(address, Offer calldata, bytes calldata, Ranking calldata, address[] calldata, bytes[] calldata)
        external
        view
        returns (uint256);
}

/// @notice Locks the winning price. The rules run in the Rules module, reached through
///         the router's own address so both see the same storage.
contract Awarding is IBindrEvents {
    function award(
        Offer calldata o,
        bytes calldata offerSig,
        Ranking calldata rk,
        address[] calldata ranked,
        bytes[] calldata rankSigs
    ) external {
        uint256 f = IRules(address(this)).failedRules(msg.sender, o, offerSig, rk, ranked, rankSigs);
        if (f != 0) revert AwardRejected(f);

        Store.S storage st = Store.s();
        Room storage r = st.room[o.roomId];
        r.status = Status.Awarded;
        r.winner = o.provider;
        r.payout = o.payout;
        r.price = o.price;
        r.dueAt = uint64(block.timestamp) + o.deliverySeconds;
        st.nonceFloor[o.roomId][o.provider] = o.nonce + 1; // this offer can't be used again
        emit RoomAwarded(o.roomId, o.provider, o.price, o.termsHash, rk.scoresHash);

        // Return the part of the escrow the deal doesn't need.
        uint256 spare = r.cfg.maxPrice - o.price;
        if (spare != 0) Store.pay(r.cfg.token, r.cfg.refundTo, spare);
    }
}
