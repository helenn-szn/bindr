/**
 * Opens a long-running sandbox Room on Tachi for the dashboard's award console.
 *
 * The Room stays open for 29 days: providers are admitted, sign their offers (the prices
 * Room 4's agents negotiated) and the ranking evaluators sign the table. Its buyer is a
 * dedicated sandbox key (index 12) with a capped amount of sats, so the dashboard server can
 * send visitors' awards as real transactions. The server only ever sends awards that the
 * contract will refuse, so the Room is never closed.
 *
 *   npm run room:sandbox      writes runs/sandbox.json and SANDBOX_BUYER_KEY to .env
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { schnorr } from "@noble/curves/secp256k1";
import { encodeAbiParameters, encodeFunctionData, keccak256, stringToHex, type Address, type Hex } from "viem";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { FLEET, accountAt, keyAt } from "./fleet.js";
import {
  DOMAIN,
  ESCROW_TOKEN,
  ROUTER,
  TYPES,
  bindrAbi,
  call,
  tokenAbi,
  type AdmissionMsg,
  type OfferMsg,
  type RankingMsg,
  type RoomConfig,
} from "./bindr.js";
import { discover, signAdmission } from "./coordinator.js";
import { POLICY, hashJson, rank } from "./policy.js";

const env = readEnv();
if (!env.MNEMONIC || !env.TACHI_KEY) throw new Error("Run `npm run wallet` first.");
const M = env.MNEMONIC;
const idx = (l: string) => FLEET.find((a) => a.label === l)!.index;
const acct = (l: string) => accountAt(M, idx(l));
const agent = (l: string) => new Tachi(keyAt(M, idx(l)));

const source = JSON.parse(readFileSync(new URL("../runs/room-4.json", import.meta.url), "utf8"));
const treasury = new Tachi(env.TACHI_KEY);
// Dedicated sandbox buyer: not one of the 11 agents, holds only a small amount of sats.
const SANDBOX_INDEX = 12;
const buyerKey = keyAt(M, SANDBOX_INDEX);
const buyer = new Tachi(buyerKey);
if (!env.SANDBOX_BUYER_KEY) {
  appendFileSync(new URL("../.env", import.meta.url), `\nSANDBOX_BUYER_KEY=${buyerKey}\n`);
  console.log("Saved SANDBOX_BUYER_KEY to .env (add it to Vercel's environment variables)");
}
const SANDBOX_SATS = BigInt(process.env.SANDBOX_SATS ?? "30000");
const coordinator = agent("coordinator");
const DAYS = 29n * 24n * 3600n;
const t0 = await treasury.chainTime();
const policy = { ...POLICY, negotiationMinutes: 29 * 24 * 60, sandbox: true };

const cfg: RoomConfig = {
  buyer: buyer.address,
  token: ESCROW_TOKEN,
  refundTo: treasury.address,
  attester: coordinator.address,
  minPrice: BigInt(POLICY.minPrice),
  maxPrice: BigInt(POLICY.maxPrice),
  maxDeliverySeconds: POLICY.maxDeliveryHours * 3600,
  evaluationSeconds: POLICY.evaluationHours * 3600,
  negotiationEnds: t0 + DAYS,
  topN: POLICY.topN,
  rankQuorum: POLICY.rankQuorum,
  deliveryQuorum: POLICY.deliveryQuorum,
  policyHash: hashJson(policy),
};
const rankers = ["ranker-1", "ranker-2", "ranker-3"].map((l) => acct(l).address);
const approvers = [acct("delivery").address];
const data = (fn: string, args: readonly unknown[]) => encodeFunctionData({ abi: bindrAbi, functionName: fn, args });

if ((await buyer.sats()) < SANDBOX_SATS / 3n) {
  const owner = Buffer.from(schnorr.getPublicKey(Buffer.from(buyerKey.slice(2), "hex"))).toString("hex");
  await treasury.send(`fund sandbox buyer with ${SANDBOX_SATS} sats`, { to: treasury.address, data: "0x", pay: [{ owner, amount: SANDBOX_SATS }] });
}
await treasury.send("mint", { to: ESCROW_TOKEN, data: encodeFunctionData({ abi: tokenAbi, functionName: "mint", args: [treasury.address, cfg.maxPrice] }) });
await treasury.send("approve", { to: ESCROW_TOKEN, data: encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [ROUTER, cfg.maxPrice] }) });
const id = (await call<bigint>(treasury, ROUTER, bindrAbi, "roomCount")) + 1n;
const opened = await treasury.send(`open sandbox Room ${id}`, { to: ROUTER, data: data("openRoom", [cfg, rankers, approvers]) });

const trusted = [acct("delivery").address];
const found = (await discover(coordinator, trusted)).filter((f) => f.checks.every((c) => c.pass));
const admitted: Record<string, { address: Address; agentId: string; tx: string; reputation: { n: number; avg: number } }> = {};
for (const { profile: p } of found) {
  const a: AdmissionMsg = {
    roomId: id,
    provider: p.address!,
    payout: p.address!,
    agentId: p.agentId,
    ethBlock: p.ethBlock,
    recordsHash: p.recordsHash,
    expiry: (await treasury.chainTime()) + 1800n,
  };
  const s = await coordinator.send(`admit ${p.name}`, { to: ROUTER, data: data("admit", [a, await signAdmission(acct("coordinator"), a)]) });
  admitted[p.name] = { address: p.address!, agentId: p.agentId.toString(), tx: s.url, reputation: p.reputation };
}

// Offers at the prices Room 4's agents negotiated, valid for the Room's lifetime.
const expiry = t0 + DAYS;
const offers: Record<string, OfferMsg & { signature: Hex; terms: string }> = {};
for (const o of source.offers as { name: string; price: string; deliverySeconds: number; terms: string }[]) {
  const a = admitted[o.name];
  if (!a) continue;
  const msg: OfferMsg = {
    roomId: id,
    provider: a.address,
    payout: a.address,
    price: BigInt(o.price),
    deliverySeconds: o.deliverySeconds,
    termsHash: keccak256(stringToHex(o.terms)),
    nonce: 1n,
    expiry,
  };
  const signature = await acct(o.name.split(".")[0]).signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Offer", message: msg });
  offers[o.name] = { ...msg, signature, terms: o.terms };
}

const fit: Record<string, number> = Object.fromEntries((source.scores as { provider: string; parts: { fit: number } }[]).map((s) => [s.provider, s.parts.fit]));
const table = rank(
  Object.entries(offers).map(([name, o]) => ({
    provider: name,
    price: Number(o.price),
    deliveryHours: o.deliverySeconds / 3600,
    fit: fit[name] ?? 70,
    reputation: admitted[name].reputation,
  })),
);
const order = table.filter((t) => t.eligible).map((t) => admitted[t.provider].address);
const ranking: RankingMsg = { roomId: id, rankingHash: keccak256(encodeAbiParameters([{ type: "address[]" }], [order])), scoresHash: hashJson(table) };
const rankSigs: Hex[] = [];
for (const l of ["ranker-1", "ranker-2"]) rankSigs.push(await acct(l).signTypedData({ domain: DOMAIN, types: TYPES, primaryType: "Ranking", message: ranking }));

// Sanity check against the live contract: the honest award passes, so the attack box is meaningful.
const top = offers[table[0].provider];
const f = await call<bigint>(buyer, ROUTER, bindrAbi, "failedRules", [buyer.address, top, top.signature, ranking, order, rankSigs]);
console.log(`honest award of ${table[0].provider}: ${f === 0n ? "passes" : `fails (${f})`}`);

writeFileSync(
  new URL("../runs/sandbox.json", import.meta.url),
  JSON.stringify(
    { roomId: id, openTx: opened.url, config: cfg, policy, buyer: buyer.address, admitted, offers, scores: table, ranking, ranked: order, rankSigs, rankingSigners: ["ranker-1.bindr.eth", "ranker-2.bindr.eth"] },
    (_, v) => (typeof v === "bigint" ? v.toString() : v),
    2,
  ),
);
console.log(`\nSandbox Room ${id} open until ${new Date(Number(cfg.negotiationEnds) * 1000).toISOString()}. Saved runs/sandbox.json`);
