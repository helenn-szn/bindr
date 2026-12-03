// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Admission as AdmissionMsg} from "../Types.sol";
import {Store, Room, Status, IBindrEvents} from "./Base.sol";

/// @notice Admits providers on the coordinator's attestation; lets providers cancel old offers.
contract Admission is IBindrEvents {
    function admit(AdmissionMsg calldata a, bytes calldata sig) external {
        Store.S storage st = Store.s();
        Room storage r = st.room[a.roomId];
        if (r.status != Status.Open || block.timestamp > r.cfg.negotiationEnds) revert BadStatus();
        if (a.expiry < block.timestamp) revert InvalidAdmission();
        if (st.sigs.admissionSigner(address(this), a, sig) != r.cfg.attester) revert InvalidAdmission();
        _clear(st, a.roomId, r, a.provider);
        _clear(st, a.roomId, r, a.payout);
        st.payout[a.roomId][a.provider] = a.payout;
        emit ProviderAdmitted(a.roomId, a.provider, a.payout, a.agentId, a.ethBlock, a.recordsHash);
    }

    /// Providers and their payout accounts can't hold any other role in the Room.
    function _clear(Store.S storage st, uint256 id, Room storage r, address x) private view {
        if (x == address(0) || x == r.cfg.buyer || x == r.cfg.attester || x == r.cfg.refundTo || st.role[id][x] != 0) {
            revert RoleClash(x);
        }
    }

    /// @notice Cancel every offer this provider signed with a nonce below `belowNonce`.
    function cancelOffers(uint256 roomId, uint64 belowNonce) external {
        Store.S storage st = Store.s();
        if (belowNonce <= st.nonceFloor[roomId][msg.sender]) revert InvalidConfig();
        st.nonceFloor[roomId][msg.sender] = belowNonce;
        emit OffersCancelled(roomId, msg.sender, belowNonce);
    }
}
