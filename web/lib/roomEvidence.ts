import "server-only";
import { unstable_cache } from "next/cache";
import { TachiClient, TX_CALL } from "@tachibtc/tachi-sdk-ts";
import { decodeEventLog, decodeFunctionData, parseAbi, parseAbiItem, type Abi, type Hex } from "viem";
import { addr, EXPLORER, TACHI_RPC } from "./chain";
import { bindrAbi } from "./data";

const tachi = new TachiClient({ baseUrl: TACHI_RPC, timeoutMs: 6_000 });
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const roomEvents = parseAbi([
  "event RoomOpened(uint256 indexed roomId, address indexed buyer, uint96 maxPrice, bytes32 policyHash)",
  "event RoomAwarded(uint256 indexed roomId, address indexed provider, uint96 price, bytes32 termsHash, bytes32 scoresHash)",
  "event Delivered(uint256 indexed roomId, address indexed provider, bytes32 deliveryHash)",
  "event DeliveryVoted(uint256 indexed roomId, address indexed evaluator, bool approved)",
  "event Released(uint256 indexed roomId, address indexed payout, uint96 amount)",
  "event Refunded(uint256 indexed roomId, address indexed to, uint256 amount)",
]);

// Public receipt references, discovered from the router's Signet events.
const receipts: Record<string, string[]> = {
  "45": [
    "f34ca2d9d78859f6bd36a4e71cecbf9e4a07c7e08a1100b49b0ad2360476e54e",
    "16fa7c1a6cc6ef09a38ec185db952ca18e0c151f9cdb53d6dc044402afc430db",
    "a5a13ab2140aec1c155158b7f7a9c6addd73f4b648538c8ca4e97be81bae30f9",
    "c61bb28d26e186f38f4ed266404646071653e9a55c8d86929ebfdfb18e81b87a",
  ],
};

/** Reads the calldata slot from the signed Tachi EVM call wire format. */
function calldata(hex: string, router: string): Hex | null {
  const bytes = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (bytes[1] !== TX_CALL) return null;
  let pos = 2;
  const read16 = () => { const value = bytes.readUInt16BE(pos); pos += 2; return value; };
  const read32 = () => { const value = bytes.readUInt32BE(pos); pos += 4; return value; };
  const skip16 = () => { const length = read16(); pos += length; };
  const inputs = read16();
  for (let i = 0; i < inputs; i++) {
    pos += 76; // VTXO ID, L1 outpoint, and value
    skip16();
  }
  const outputs = read16();
  for (let i = 0; i < outputs; i++) {
    skip16(); // owner
    pos += 8;
    skip16(); // script
  }
  pos += 16; // fee and nonce
  skip16(); // public key
  skip16(); // signature
  const psbt = read32();
  pos += psbt + 16; // gas limit and gas price
  const target = bytes.subarray(pos, pos + 20).toString("hex");
  pos += 20;
  const length = read32();
  if (`0x${target}` !== router || pos + length !== bytes.length) return null;
  return `0x${bytes.subarray(pos).toString("hex")}`;
}

const amount = (value: bigint) => `${value.toLocaleString("en-US")} BXT`;

export const roomEvidence = unstable_cache(async (id: string, refundTo: string, escrowToken: string) => {
  const hashes = receipts[id];
  if (!hashes) return null;
  const router = addr("Bindr").toLowerCase();
  const abi = bindrAbi() as Abi;
  const rows = await Promise.all(hashes.map(async (hash) => {
    const receipt = await tachi.getEvmReceipt(hash).catch(() => null);
    if (receipt?.status !== 1) return null;
    const events = receipt.logs.flatMap((log) => {
      if (log.address.toLowerCase() !== router) return [];
      try {
        const event = decodeEventLog({ abi: roomEvents, topics: log.topics as [Hex, ...Hex[]], data: log.data as Hex });
        return event.args.roomId === BigInt(id) ? [event] : [];
      } catch {
        return [];
      }
    });
    if (!events.length) return null;
    const url = `${EXPLORER}/tx/${hash}`;
    const entries = events.flatMap(({ eventName, args }) => {
      const entry = (label: string, detail?: string) => [{ label, detail, url }];
      switch (eventName) {
        case "RoomOpened": return entry("Escrow funded", amount(args.maxPrice));
        case "RoomAwarded": return entry("Winning offer accepted", amount(args.price));
        case "Delivered": return entry("Delivery hash recorded");
        case "DeliveryVoted": return entry(args.approved ? "Delivery approved" : "Delivery rejected", String(args.evaluator));
        case "Released": return entry("Payout released", amount(args.amount));
        case "Refunded": return entry("Escrow refunded", amount(args.amount));
      }
    });
    const award = events.find((event) => event.eventName === "RoomAwarded");
    if (!award) return { entries };
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== escrowToken.toLowerCase()) continue;
      try {
        const { args } = decodeEventLog({ abi: [transfer], topics: log.topics as [Hex, ...Hex[]], data: log.data as Hex });
        if (args.from.toLowerCase() === router && args.to.toLowerCase() === refundTo.toLowerCase()) {
          entries.push({ label: "Unused budget returned", detail: amount(args.value), url });
        }
      } catch {
        // Ignore other token events.
      }
    }
    try {
      const raw = await tachi.getRawTransaction(hash);
      const data = calldata(raw.hex, router);
      if (!data) return { entries };
      const decoded = decodeFunctionData({ abi, data });
      if (decoded.functionName !== "award" || !decoded.args) return { entries };
      const [offer, signature, ranking, ranked, rankSigs] = decoded.args as unknown as [
        { roomId: bigint; provider: Hex; deliverySeconds: number; payout: Hex; termsHash: Hex },
        Hex, { rankingHash: Hex; scoresHash: Hex }, Hex[], Hex[],
      ];
      if (offer.roomId !== BigInt(id)) return { entries };
      return {
        entries,
        award: {
          provider: offer.provider, payout: offer.payout, hours: offer.deliverySeconds / 3600,
          termsHash: offer.termsHash, signature, rankHash: ranking.rankingHash,
          scoresHash: ranking.scoresHash, ranked, signerCount: rankSigs.length,
        },
      };
    } catch {
      return { entries };
    }
  }));
  return {
    entries: rows.flatMap((row) => row?.entries ?? []),
    award: rows.find((row) => row?.award)?.award,
  };
}, ["public-room-evidence-v1"], { revalidate: 60 });
