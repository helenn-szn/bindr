// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Store, Room} from "./Base.sol";

/// @notice Read-only views for agents and the dashboard.
contract Reader {
    function room(uint256 id) external view returns (Room memory) {
        return Store.s().room[id];
    }

    function roles(uint256 id) external view returns (address[] memory rankers, address[] memory approvers) {
        Store.S storage st = Store.s();
        return (st.rankers[id], st.approvers[id]);
    }

    function roomCount() external view returns (uint256) {
        return Store.s().rooms;
    }

    function signatures() external view returns (address) {
        return address(Store.s().sigs);
    }

    function roleOf(uint256 id, address a) external view returns (uint8) {
        return Store.s().role[id][a];
    }

    function payoutOf(uint256 id, address provider) external view returns (address) {
        return Store.s().payout[id][provider];
    }

    function nonceFloor(uint256 id, address provider) external view returns (uint64) {
        return Store.s().nonceFloor[id][provider];
    }
}
