// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RoomConfig} from "../Types.sol";
import {Signatures} from "../Signatures.sol";

interface IERC20Lite {
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

enum Status { None, Open, Awarded, Delivered, Paid, Refunded }

struct Room {
    RoomConfig cfg;
    Status status;
    address winner;
    address payout;
    uint96 price;
    uint64 dueAt;
    uint64 deliveredAt;
    bytes32 deliveryHash;
    uint8 yes;
    uint8 no;
}

/// @notice Events and errors every module shares (all are emitted from the router's address).
interface IBindrEvents {
    event RoomOpened(uint256 indexed roomId, address indexed buyer, uint96 maxPrice, bytes32 policyHash);
    event ProviderAdmitted(uint256 indexed roomId, address indexed provider, address payout, uint256 agentId, uint256 ethBlock, bytes32 recordsHash);
    event OffersCancelled(uint256 indexed roomId, address indexed provider, uint64 belowNonce);
    event RoomAwarded(uint256 indexed roomId, address indexed provider, uint96 price, bytes32 termsHash, bytes32 scoresHash);
    event Delivered(uint256 indexed roomId, address indexed provider, bytes32 deliveryHash);
    event DeliveryVoted(uint256 indexed roomId, address indexed evaluator, bool approved);
    event Released(uint256 indexed roomId, address indexed payout, uint96 amount);
    event Refunded(uint256 indexed roomId, address indexed to, uint256 amount);
    event Incident(uint256 indexed roomId, address indexed provider, address indexed reporter, bytes32 evidence);

    error InvalidConfig();
    error RoleClash(address who);
    error Forbidden();
    error BadStatus();
    error InvalidAdmission();
    error AwardRejected(uint256 failedRules);
    error NotYet();
    error TokenTransferFailed();
}

/// @notice Namespaced storage shared by the router and all modules.
library Store {
    // keccak256("bindr.hack.store") - 1
    bytes32 constant POSITION = 0xe0f90c4596323da997f66c47d53fa75208f1b72f796732ed2739c0da054268b3;

    struct S {
        Signatures sigs;
        uint256 rooms;
        mapping(uint256 => Room) room;
        mapping(uint256 => address[]) rankers;
        mapping(uint256 => address[]) approvers;
        mapping(uint256 => mapping(address => uint8)) role;        // 1 = ranker, 2 = delivery evaluator
        mapping(uint256 => mapping(address => address)) payout;    // admitted provider -> payout
        mapping(uint256 => mapping(address => uint64)) nonceFloor; // offers below are cancelled
        mapping(uint256 => mapping(address => bool)) voted;
    }

    function s() internal pure returns (S storage st) {
        bytes32 p = POSITION;
        assembly {
            st.slot := p
        }
    }

    function pay(address token, address to, uint256 amount) internal {
        if (!IERC20Lite(token).transfer(to, amount)) revert IBindrEvents.TokenTransferFailed();
    }
}
