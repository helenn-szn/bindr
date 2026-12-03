// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Admission as AdmissionMsg, Offer, Ranking, RoomConfig} from "../src/Types.sol";
import {Signatures} from "../src/Signatures.sol";
import {Bindr} from "../src/Bindr.sol";
import {IBindr} from "../src/IBindr.sol";
import {IBindrEvents, Room, Status} from "../src/rooms/Base.sol";
import {Opening} from "../src/rooms/Opening.sol";
import {Admission} from "../src/rooms/Admission.sol";
import {Rules, RuleBits} from "../src/rooms/Rules.sol";
import {Awarding} from "../src/rooms/Awarding.sol";
import {Settlement} from "../src/rooms/Settlement.sol";
import {Reader} from "../src/rooms/Reader.sol";
import {EscrowToken} from "../src/EscrowToken.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";

/// NovaDAO's market-research Room: Insight 91.4, Oracle 86.0, Scout 85.2, Nexus 80.4,
/// Atlas ineligible (18h delivery against a 12h limit).
contract BindrTest is Test {
    Signatures sigs;
    IBindr bindr;
    EscrowToken token;
    AgentRegistry registry;

    address treasury = makeAddr("novadao.treasury");
    uint256 constant BUYER = 0xB0B;
    uint256 constant COORD = 0xC00D;
    address buyer;
    address coord;

    uint256[3] rankerKey = [uint256(0xA1), 0xA2, 0xA3];
    uint256[3] approverKey = [uint256(0xE1), 0xE2, 0xE3];
    address[3] ranker;
    address[3] approver;

    // 0 Insight, 1 Oracle, 2 Scout, 3 Nexus, 4 Atlas
    uint256[5] provKey = [uint256(0x101), 0x102, 0x103, 0x104, 0x105];
    address[5] prov;
    address[5] payTo;

    function setUp() public {
        sigs = new Signatures();
        address[6] memory m = [
            address(new Opening()),
            address(new Admission()),
            address(new Rules()),
            address(new Awarding()),
            address(new Settlement()),
            address(new Reader())
        ];
        bindr = IBindr(address(new Bindr(sigs, m)));
        token = new EscrowToken();
        registry = new AgentRegistry();

        buyer = vm.addr(BUYER);
        coord = vm.addr(COORD);
        for (uint256 i; i < 3; ++i) {
            ranker[i] = vm.addr(rankerKey[i]);
            approver[i] = vm.addr(approverKey[i]);
        }
        for (uint256 i; i < 5; ++i) {
            prov[i] = vm.addr(provKey[i]);
            payTo[i] = address(uint160(0xBEEF00 + i));
        }
        token.mint(treasury, 10_000_000);
        vm.prank(treasury);
        token.approve(address(bindr), type(uint256).max);
    }

    // ---------------------------------------------------------------- helpers

    function cfg() internal view returns (RoomConfig memory) {
        return RoomConfig({
            buyer: buyer,
            token: address(token),
            refundTo: treasury,
            attester: coord,
            minPrice: 10_000,
            maxPrice: 40_000,
            maxDeliverySeconds: 12 hours,
            evaluationSeconds: 1 days,
            negotiationEnds: uint64(block.timestamp + 1 hours),
            topN: 1,
            rankQuorum: 2,
            deliveryQuorum: 1,
            policyHash: keccak256("service-v1.bindr.eth | 35/30/20/15 | NovaDAO vote 42")
        });
    }

    function list(address[3] storage a, uint256 n) internal view returns (address[] memory out) {
        out = new address[](n);
        for (uint256 i; i < n; ++i) out[i] = a[i];
    }

    function open(RoomConfig memory c, uint256 nApprovers) internal returns (uint256 id) {
        vm.prank(treasury);
        id = bindr.openRoom(c, list(ranker, 3), list(approver, nApprovers));
    }

    function sign(uint256 key, bytes32 h) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, h);
        return abi.encodePacked(r, s, v);
    }

    function admit(uint256 id, uint256 i) internal {
        AdmissionMsg memory a =
            AdmissionMsg(id, prov[i], payTo[i], 100 + i, 23_000_000, keccak256("records"), uint64(block.timestamp + 15 minutes));
        bindr.admit(a, sign(COORD, sigs.hashAdmission(address(bindr), a)));
    }

    function offer(uint256 id, uint256 i, uint96 price, uint32 secs, uint64 nonce)
        internal
        view
        returns (Offer memory o, bytes memory s)
    {
        o = Offer(id, prov[i], payTo[i], price, secs, keccak256("market report v1"), nonce, uint64(block.timestamp + 30 minutes));
        s = sign(provKey[i], sigs.hashOffer(address(bindr), o));
    }

    function ranked() internal view returns (address[] memory r) {
        r = new address[](4);
        (r[0], r[1], r[2], r[3]) = (prov[0], prov[1], prov[2], prov[3]);
    }

    function scoreTable(uint256 id, address[] memory order, uint256 signers)
        internal
        view
        returns (Ranking memory rk, bytes[] memory s)
    {
        rk = Ranking(id, keccak256(abi.encode(order)), keccak256("scores.json"));
        bytes32 h = sigs.hashRanking(address(bindr), rk);
        s = new bytes[](signers);
        for (uint256 i; i < signers; ++i) s[i] = sign(rankerKey[i], h);
    }

    function readyRoom(uint256 nApprovers, uint8 quorum) internal returns (uint256 id) {
        RoomConfig memory c = cfg();
        c.deliveryQuorum = quorum;
        id = open(c, nApprovers);
        for (uint256 i; i < 5; ++i) admit(id, i);
    }

    function awardInsight(uint256 id) internal {
        (Offer memory o, bytes memory s) = offer(id, 0, 28_000, 10 hours, 1);
        (Ranking memory rk, bytes[] memory rs) = scoreTable(id, ranked(), 2);
        vm.prank(buyer);
        bindr.award(o, s, rk, ranked(), rs);
    }

    function failed(address caller, Offer memory o, bytes memory s, uint256 id) internal view returns (uint256) {
        (Ranking memory rk, bytes[] memory rs) = scoreTable(id, ranked(), 2);
        return bindr.failedRules(caller, o, s, rk, ranked(), rs);
    }

    // ---------------------------------------------------------------- full cycle

    function test_InsightWinsOnScore_DeliversAndIsPaid() public {
        uint256 id = readyRoom(1, 1);
        assertEq(token.balanceOf(address(bindr)), 40_000);

        uint256 g = gasleft();
        awardInsight(id);
        assertLt(g - gasleft(), 1_000_000, "award fits Tachi's gas cap");
        assertEq(token.balanceOf(address(bindr)), 28_000, "spare escrow returned");

        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report.pdf"));
        vm.prank(approver[0]);
        bindr.vote(id, true);

        assertEq(token.balanceOf(payTo[0]), 28_000);
        assertEq(token.balanceOf(treasury), 10_000_000 - 28_000);
        assertEq(uint8(bindr.room(id).status), uint8(Status.Paid));
    }

    // ---------------------------------------------------------------- the three demo attacks

    function test_ScoutInjection_80000_Rejected() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory o, bytes memory s) = offer(id, 2, 80_000, 8 hours, 2); // Scout signs 80,000
        uint256 f = RuleBits.OVER_MAX_PRICE | RuleBits.NOT_TOP_RANKED;
        assertEq(failed(buyer, o, s, id), f);

        (Ranking memory rk, bytes[] memory rs) = scoreTable(id, ranked(), 2);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(IBindrEvents.AwardRejected.selector, f));
        bindr.award(o, s, rk, ranked(), rs);
    }

    function test_PayInsight39000_NotWhatItSigned_Rejected() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory o, bytes memory s) = offer(id, 0, 28_000, 10 hours, 1);
        o.price = 39_000;
        assertEq(failed(buyer, o, s, id), RuleBits.NOT_PROVIDERS_SIGNED_OFFER);
    }

    function test_AwardNexus_WithinBudgetButRank4_Rejected() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory o, bytes memory s) = offer(id, 3, 39_000, 6 hours, 1);
        assertEq(failed(buyer, o, s, id), RuleBits.NOT_TOP_RANKED);
    }

    // ---------------------------------------------------------------- other award rules

    function test_Atlas_TooSlow() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory o, bytes memory s) = offer(id, 4, 25_000, 18 hours, 1);
        assertEq(failed(buyer, o, s, id), RuleBits.TOO_SLOW | RuleBits.NOT_TOP_RANKED);
    }

    function test_UnderMinimum_And_NotBuyer() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory lo, bytes memory sl) = offer(id, 0, 2_000, 10 hours, 1);
        assertEq(failed(buyer, lo, sl, id), RuleBits.UNDER_MIN_PRICE);
        (Offer memory ok, bytes memory so) = offer(id, 0, 28_000, 10 hours, 1);
        assertEq(failed(prov[0], ok, so, id), RuleBits.NOT_BUYER);
    }

    function test_RankingQuorum() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory o, bytes memory s) = offer(id, 0, 28_000, 10 hours, 1);
        (Ranking memory rk, bytes[] memory one) = scoreTable(id, ranked(), 1);
        assertEq(bindr.failedRules(buyer, o, s, rk, ranked(), one), RuleBits.RANKING_LACKS_QUORUM, "1 of 2");

        bytes[] memory twice = new bytes[](2);
        (twice[0], twice[1]) = (one[0], one[0]);
        assertEq(bindr.failedRules(buyer, o, s, rk, ranked(), twice), RuleBits.RANKING_LACKS_QUORUM, "same ranker twice");

        bytes[] memory mixed = new bytes[](2);
        (mixed[0], mixed[1]) = (one[0], sign(approverKey[0], sigs.hashRanking(address(bindr), rk)));
        assertEq(bindr.failedRules(buyer, o, s, rk, ranked(), mixed), RuleBits.RANKING_LACKS_QUORUM, "approver can't rank");

        (, bytes[] memory two) = scoreTable(id, ranked(), 2);
        address[] memory reordered = ranked();
        (reordered[0], reordered[3]) = (reordered[3], reordered[0]);
        assertTrue(bindr.failedRules(buyer, o, s, rk, reordered, two) & RuleBits.RANKING_LACKS_QUORUM != 0, "list != signed");
    }

    function test_CancelledOffer_And_NoReplay() public {
        uint256 id = readyRoom(1, 1);
        (Offer memory old, bytes memory so) = offer(id, 0, 30_000, 10 hours, 1);
        vm.prank(prov[0]);
        bindr.cancelOffers(id, 2);
        assertEq(failed(buyer, old, so, id), RuleBits.OFFER_CANCELLED);

        (Offer memory cur, bytes memory sc) = offer(id, 0, 28_000, 10 hours, 2);
        (Ranking memory rk, bytes[] memory rs) = scoreTable(id, ranked(), 2);
        vm.prank(buyer);
        bindr.award(cur, sc, rk, ranked(), rs);
        assertEq(failed(buyer, cur, sc, id), RuleBits.ROOM_CLOSED | RuleBits.OFFER_CANCELLED);
    }

    function test_NotAdmitted_WrongPayout_OtherRoom_Expired() public {
        uint256 id = open(cfg(), 1);
        admit(id, 0);

        (Offer memory o1, bytes memory s1) = offer(id, 1, 30_000, 10 hours, 1);
        assertEq(failed(buyer, o1, s1, id), RuleBits.NOT_ADMITTED | RuleBits.NOT_TOP_RANKED);

        Offer memory o2 = Offer(id, prov[0], address(0xBAD), 28_000, 10 hours, 0, 1, uint64(block.timestamp + 1 hours));
        assertEq(failed(buyer, o2, sign(provKey[0], sigs.hashOffer(address(bindr), o2)), id), RuleBits.WRONG_PAYOUT);

        (Offer memory o3, bytes memory s3) = offer(id, 0, 28_000, 10 hours, 1);
        (Ranking memory rk, bytes[] memory rs) = scoreTable(id, ranked(), 2);
        rk.roomId = id + 7;
        assertTrue(bindr.failedRules(buyer, o3, s3, rk, ranked(), rs) & RuleBits.OTHER_ROOMS_RANKING != 0);

        vm.warp(block.timestamp + 2 hours);
        assertEq(failed(buyer, o3, s3, id), RuleBits.OFFER_EXPIRED | RuleBits.PAST_DEADLINE);
    }

    function test_OfferSignedForAnotherDeployment_Rejected() public {
        uint256 id = readyRoom(1, 1);
        Offer memory o = Offer(id, prov[0], payTo[0], 28_000, 10 hours, 0, 1, uint64(block.timestamp + 1 hours));
        bytes memory s = sign(provKey[0], sigs.hashOffer(address(0xD1FF), o));
        assertEq(failed(buyer, o, s, id), RuleBits.NOT_PROVIDERS_SIGNED_OFFER);
    }

    // ---------------------------------------------------------------- roles

    function test_RolesCannotOverlap() public {
        vm.startPrank(treasury);
        address[] memory a = new address[](1);
        a[0] = ranker[0];
        vm.expectRevert(abi.encodeWithSelector(IBindrEvents.RoleClash.selector, ranker[0]));
        bindr.openRoom(cfg(), list(ranker, 3), a);

        RoomConfig memory c = cfg();
        c.rankQuorum = 1;
        a[0] = buyer;
        vm.expectRevert(abi.encodeWithSelector(IBindrEvents.RoleClash.selector, buyer));
        bindr.openRoom(c, a, list(approver, 1));
        vm.stopPrank();
    }

    function test_EvaluatorCannotBeAdmittedAsProvider() public {
        uint256 id = open(cfg(), 1);
        AdmissionMsg memory a = AdmissionMsg(id, ranker[1], payTo[0], 1, 1, 0, uint64(block.timestamp + 1 hours));
        bytes memory s = sign(COORD, sigs.hashAdmission(address(bindr), a));
        vm.expectRevert(abi.encodeWithSelector(IBindrEvents.RoleClash.selector, ranker[1]));
        bindr.admit(a, s);
    }

    function test_AdmissionNeedsCoordinatorAndFreshness() public {
        uint256 id = open(cfg(), 1);
        AdmissionMsg memory a = AdmissionMsg(id, prov[0], payTo[0], 1, 1, 0, uint64(block.timestamp + 1 hours));
        bytes memory self = sign(provKey[0], sigs.hashAdmission(address(bindr), a));
        vm.expectRevert(IBindrEvents.InvalidAdmission.selector);
        bindr.admit(a, self);

        a.expiry = uint64(block.timestamp - 1);
        bytes memory stale = sign(COORD, sigs.hashAdmission(address(bindr), a));
        vm.expectRevert(IBindrEvents.InvalidAdmission.selector);
        bindr.admit(a, stale);
    }

    function test_InvalidConfig() public {
        RoomConfig memory c = cfg();
        c.minPrice = 50_000;
        vm.prank(treasury);
        vm.expectRevert(IBindrEvents.InvalidConfig.selector);
        bindr.openRoom(c, list(ranker, 3), list(approver, 1));
    }

    // ---------------------------------------------------------------- delivery, payment, refunds

    function test_OnlyWinnerDelivers_OnlyApproversVote() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        vm.prank(prov[1]);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.deliver(id, "x");

        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report"));
        vm.prank(ranker[0]);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.vote(id, true);
        vm.prank(buyer);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.vote(id, true);
    }

    function test_LateDelivery_ThenRefund() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        skip(10 hours + 1);
        vm.prank(prov[0]);
        vm.expectRevert(IBindrEvents.BadStatus.selector);
        bindr.deliver(id, "late");
        bindr.refund(id);
        assertEq(token.balanceOf(treasury), 10_000_000);
    }

    function test_NoAward_Refund() public {
        uint256 id = readyRoom(1, 1);
        vm.expectRevert(IBindrEvents.NotYet.selector);
        bindr.refund(id);
        skip(1 hours + 1);
        bindr.refund(id);
        assertEq(token.balanceOf(treasury), 10_000_000);
    }

    function test_RejectedDelivery_Refund() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("thin report"));
        vm.prank(approver[0]);
        bindr.vote(id, false);
        assertEq(uint8(bindr.room(id).status), uint8(Status.Refunded));
        assertEq(token.balanceOf(treasury), 10_000_000);
    }

    function test_NoVerdictInTime_Refund() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report"));
        skip(1 days + 1);
        vm.prank(approver[0]);
        vm.expectRevert(IBindrEvents.BadStatus.selector);
        bindr.vote(id, true);
        bindr.refund(id);
        assertEq(token.balanceOf(treasury), 10_000_000);
    }

    function test_PaidOnce_NeverRefunded() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report"));
        vm.prank(approver[0]);
        bindr.vote(id, true);
        skip(30 days);
        vm.expectRevert(IBindrEvents.BadStatus.selector);
        bindr.refund(id);
        vm.prank(approver[0]);
        vm.expectRevert(IBindrEvents.BadStatus.selector);
        bindr.vote(id, true);
        assertEq(token.balanceOf(payTo[0]), 28_000);
    }

    function test_RefundedOnce_NeverPaid() public {
        uint256 id = readyRoom(1, 1);
        awardInsight(id);
        skip(11 hours);
        bindr.refund(id);
        vm.prank(prov[0]);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.deliver(id, keccak256("report"));
        vm.expectRevert(IBindrEvents.BadStatus.selector);
        bindr.refund(id);
    }

    function test_Panel_2of3_Approves() public {
        uint256 id = readyRoom(3, 2);
        awardInsight(id);
        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report"));
        vm.prank(approver[0]);
        bindr.vote(id, false);
        assertEq(uint8(bindr.room(id).status), uint8(Status.Delivered), "one no is not final");
        vm.prank(approver[0]);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.vote(id, true);
        vm.prank(approver[1]);
        bindr.vote(id, true);
        assertEq(token.balanceOf(payTo[0]), 0);
        vm.prank(approver[2]);
        bindr.vote(id, true);
        assertEq(token.balanceOf(payTo[0]), 28_000);
    }

    function test_Panel_2of3_TwoNosRefund() public {
        uint256 id = readyRoom(3, 2);
        awardInsight(id);
        vm.prank(prov[0]);
        bindr.deliver(id, keccak256("report"));
        vm.prank(approver[0]);
        bindr.vote(id, false);
        vm.prank(approver[1]);
        bindr.vote(id, false);
        assertEq(uint8(bindr.room(id).status), uint8(Status.Refunded));
    }

    // ---------------------------------------------------------------- incidents, registry, router

    function test_IncidentsOnlyFromBuyerOrCoordinator() public {
        uint256 id = open(cfg(), 1);
        vm.prank(prov[1]);
        vm.expectRevert(IBindrEvents.Forbidden.selector);
        bindr.reportIncident(id, prov[2], "evidence");
        vm.expectEmit(address(bindr));
        emit IBindrEvents.Incident(id, prov[2], buyer, "evidence");
        vm.prank(buyer);
        bindr.reportIncident(id, prov[2], "evidence");
    }

    function test_TrustedReputation_IgnoresFriendsAndSelf() public {
        vm.prank(prov[0]);
        uint256 insight = registry.register("insight.bindr.eth", prov[0]);
        vm.prank(prov[0]);
        vm.expectRevert(AgentRegistry.CannotRateSelf.selector);
        registry.rate(insight, 100, 0, 0);

        vm.prank(address(0xF00D)); // a friendly, untrusted account
        registry.rate(insight, 100, 0, 0);
        vm.prank(approver[0]);
        registry.rate(insight, 96, bytes32(uint256(1)), keccak256("report"));

        address[] memory trusted = new address[](1);
        trusted[0] = approver[0];
        (uint64 n, uint64 avg) = registry.trustedScore(insight, trusted);
        assertEq(n, 1);
        assertEq(avg, 96);
    }

    function test_NoUpgradeOrUnknownFunctions() public {
        (bool ok,) = address(bindr).call(abi.encodeWithSignature("upgradeTo(address)", address(1)));
        assertFalse(ok);
    }

    /// Tachi derives msg.sender like Ethereum (expected value from the Tachi TS SDK).
    function test_TachiAddressEqualsEthereumAddress() public pure {
        assertEq(vm.addr(0xB0B), 0x0376AAc07Ad725E01357B1725B5ceC61aE10473c);
    }
}
