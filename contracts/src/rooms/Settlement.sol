// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Store, Room, Status, IBindrEvents} from "./Base.sol";

/// @notice Delivery, the delivery evaluators' votes, payment, refunds and incident reports.
contract Settlement is IBindrEvents {
    function deliver(uint256 id, bytes32 deliveryHash) external {
        Room storage r = Store.s().room[id];
        if (r.status != Status.Awarded || msg.sender != r.winner) revert Forbidden();
        if (block.timestamp > r.dueAt) revert BadStatus();
        r.status = Status.Delivered;
        r.deliveryHash = deliveryHash;
        r.deliveredAt = uint64(block.timestamp);
        emit Delivered(id, msg.sender, deliveryHash);
    }

    /// Pays once deliveryQuorum approve; refunds as soon as approval can no longer be reached.
    function vote(uint256 id, bool approve) external {
        Store.S storage st = Store.s();
        Room storage r = st.room[id];
        if (r.status != Status.Delivered || block.timestamp > r.deliveredAt + r.cfg.evaluationSeconds) {
            revert BadStatus();
        }
        if (st.role[id][msg.sender] != 2 || st.voted[id][msg.sender]) revert Forbidden();
        st.voted[id][msg.sender] = true;
        emit DeliveryVoted(id, msg.sender, approve);

        if (approve) {
            if (++r.yes >= r.cfg.deliveryQuorum) {
                r.status = Status.Paid;
                emit Released(id, r.payout, r.price);
                Store.pay(r.cfg.token, r.payout, r.price);
            }
        } else if (++r.no > st.approvers[id].length - r.cfg.deliveryQuorum) {
            _refund(id, r, r.price);
        }
    }

    /// Anyone may call once a refund is due: no award in time, missed delivery, or no verdict in time.
    function refund(uint256 id) external {
        Room storage r = Store.s().room[id];
        Status s = r.status;
        if (s == Status.Open) {
            if (block.timestamp <= r.cfg.negotiationEnds) revert NotYet();
            _refund(id, r, r.cfg.maxPrice);
        } else if (s == Status.Awarded) {
            if (block.timestamp <= r.dueAt) revert NotYet();
            _refund(id, r, r.price);
        } else if (s == Status.Delivered) {
            if (block.timestamp <= r.deliveredAt + r.cfg.evaluationSeconds) revert NotYet();
            _refund(id, r, r.price);
        } else {
            revert BadStatus(); // settled already: one payout or one refund, never both
        }
    }

    function _refund(uint256 id, Room storage r, uint256 amount) private {
        r.status = Status.Refunded;
        emit Refunded(id, r.cfg.refundTo, amount);
        Store.pay(r.cfg.token, r.cfg.refundTo, amount);
    }

    /// Evidence of attempted manipulation. A record, not a reputation penalty.
    function reportIncident(uint256 id, address provider, bytes32 evidence) external {
        Room storage r = Store.s().room[id];
        if (msg.sender != r.cfg.buyer && msg.sender != r.cfg.attester) revert Forbidden();
        emit Incident(id, provider, msg.sender, evidence);
    }
}
