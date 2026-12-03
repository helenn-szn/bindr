// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RoomConfig} from "../Types.sol";
import {Store, Room, Status, IBindrEvents, IERC20Lite} from "./Base.sol";

/// @notice Opens and funds a Room, fixing its rules and evaluator roles.
contract Opening is IBindrEvents {
    /// @param rankers evaluators who sign the score table (rankQuorum of them)
    /// @param approvers separate evaluators who approve delivery (deliveryQuorum of them)
    function openRoom(RoomConfig calldata c, address[] calldata rankers, address[] calldata approvers)
        external
        returns (uint256 id)
    {
        bool bad = c.buyer == address(0) || c.token == address(0) || c.refundTo == address(0)
            || c.attester == address(0) || c.maxPrice == 0 || c.minPrice > c.maxPrice || c.topN == 0
            || c.negotiationEnds <= block.timestamp || c.maxDeliverySeconds == 0 || c.evaluationSeconds == 0;
        bad = bad || c.rankQuorum == 0 || c.rankQuorum > rankers.length || c.deliveryQuorum == 0
            || c.deliveryQuorum > approvers.length;
        if (bad) revert InvalidConfig();

        Store.S storage st = Store.s();
        id = ++st.rooms;
        _grant(st, id, rankers, 1, c);
        _grant(st, id, approvers, 2, c);
        st.rankers[id] = rankers;
        st.approvers[id] = approvers;

        Room storage r = st.room[id];
        r.cfg = c;
        r.status = Status.Open;

        if (!IERC20Lite(c.token).transferFrom(msg.sender, address(this), c.maxPrice)) revert TokenTransferFailed();
        emit RoomOpened(id, c.buyer, c.maxPrice, c.policyHash);
    }

    /// No one may hold two roles: evaluators can't be the buyer, coordinator or treasury,
    /// and the ranking and delivery roles never overlap.
    function _grant(Store.S storage st, uint256 id, address[] calldata who, uint8 role, RoomConfig calldata c)
        private
    {
        for (uint256 i; i < who.length; ++i) {
            address a = who[i];
            if (a == address(0) || a == c.buyer || a == c.attester || a == c.refundTo || st.role[id][a] != 0) {
                revert RoleClash(a);
            }
            st.role[id][a] = role;
        }
    }
}
