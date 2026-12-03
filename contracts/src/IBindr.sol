// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Admission, Offer, Ranking, RoomConfig} from "./Types.sol";
import {Room, IBindrEvents} from "./rooms/Base.sol";

/// @notice The router's full ABI. Agents, coordinator and dashboard call Bindr through this.
interface IBindr is IBindrEvents {
    function openRoom(RoomConfig calldata c, address[] calldata rankers, address[] calldata approvers)
        external
        returns (uint256 id);
    function admit(Admission calldata a, bytes calldata sig) external;
    function cancelOffers(uint256 roomId, uint64 belowNonce) external;
    /// @return failed bit set of broken award rules (see RuleBits); 0 means the award is valid
    function failedRules(
        address caller,
        Offer calldata o,
        bytes calldata offerSig,
        Ranking calldata rk,
        address[] calldata ranked,
        bytes[] calldata rankSigs
    ) external view returns (uint256 failed);
    function award(
        Offer calldata o,
        bytes calldata offerSig,
        Ranking calldata rk,
        address[] calldata ranked,
        bytes[] calldata rankSigs
    ) external;
    function deliver(uint256 id, bytes32 deliveryHash) external;
    function vote(uint256 id, bool approve) external;
    function refund(uint256 id) external;
    function reportIncident(uint256 id, address provider, bytes32 evidence) external;

    function room(uint256 id) external view returns (Room memory);
    function roles(uint256 id) external view returns (address[] memory rankers, address[] memory approvers);
    function roomCount() external view returns (uint256);
    function signatures() external view returns (address);
    function roleOf(uint256 id, address a) external view returns (uint8);
    function payoutOf(uint256 id, address provider) external view returns (address);
    function nonceFloor(uint256 id, address provider) external view returns (uint64);
}
