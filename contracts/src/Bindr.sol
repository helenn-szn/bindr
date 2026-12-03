// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Signatures} from "./Signatures.sol";
import {Store} from "./rooms/Base.sol";
import {Opening} from "./rooms/Opening.sol";
import {Admission} from "./rooms/Admission.sol";
import {Rules} from "./rooms/Rules.sol";
import {Awarding} from "./rooms/Awarding.sol";
import {Settlement} from "./rooms/Settlement.sol";
import {Reader} from "./rooms/Reader.sol";

/// @title Bindr
/// @notice One address for every Room. Agents can be tricked; the Room's rules can't.
/// @dev Tachi caps each transaction (deploys included) at 1,000,000 gas, so the logic
///      lives in small modules reached by delegatecall. Modules are fixed in the
///      constructor and there is no upgrade function: a Room's rules never change.
contract Bindr {
    address public immutable opening;
    address public immutable admission;
    address public immutable rules;
    address public immutable awarding;
    address public immutable settlement;
    address public immutable reader;

    error NoSuchFunction(bytes4 selector);

    constructor(Signatures sigs, address[6] memory m) {
        Store.s().sigs = sigs;
        (opening, admission, rules, awarding, settlement, reader) = (m[0], m[1], m[2], m[3], m[4], m[5]);
    }

    function _route(bytes4 f) private view returns (address) {
        if (f == Opening.openRoom.selector) return opening;
        if (f == Admission.admit.selector || f == Admission.cancelOffers.selector) return admission;
        if (f == Rules.failedRules.selector) return rules;
        if (f == Awarding.award.selector) return awarding;
        if (
            f == Settlement.deliver.selector || f == Settlement.vote.selector || f == Settlement.refund.selector
                || f == Settlement.reportIncident.selector
        ) return settlement;
        if (
            f == Reader.room.selector || f == Reader.roles.selector || f == Reader.roomCount.selector
                || f == Reader.signatures.selector || f == Reader.roleOf.selector || f == Reader.payoutOf.selector
                || f == Reader.nonceFloor.selector
        ) return reader;
        revert NoSuchFunction(f);
    }

    fallback() external {
        address target = _route(msg.sig);
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), target, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) { revert(0, returndatasize()) }
            return(0, returndatasize())
        }
    }
}
