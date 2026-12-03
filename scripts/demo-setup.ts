/**
 * Prepares the website to run Rooms itself ("New Room").
 *
 *   npm run demo:setup
 *
 * 1. Funds a demo treasury (key #13 from your phrase, not the team wallet) with capped sats.
 *    It opens Rooms and holds their escrow; refunds go back to it.
 * 2. Tops up any agent that is low on Tachi gas.
 * 3. Writes vercel-env.txt (git-ignored) with one line to paste into Vercel:
 *      AGENT_KEYS={"treasury":"0x…","procurement":"0x…",…}
 *    These keys only control test sats and the agents' own records, never your phrase or team key.
 */
import { writeFileSync } from "node:fs";
import { schnorr } from "@noble/curves/secp256k1";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { FLEET, keyAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC || !env.TACHI_KEY) throw new Error("Run `npm run wallet` first.");
const M = env.MNEMONIC;
const team = new Tachi(env.TACHI_KEY);
const TREASURY_INDEX = 13;
const TREASURY_SATS = BigInt(process.env.DEMO_TREASURY_SATS ?? "60000");
const AGENT_MIN = 8_000n;
const AGENT_TOPUP = 15_000n;

const owner = (k: string) => Buffer.from(schnorr.getPublicKey(Buffer.from(k.slice(2), "hex"))).toString("hex");
const keys: Record<string, string> = { treasury: keyAt(M, TREASURY_INDEX) };
for (const a of FLEET) keys[a.label] = keyAt(M, a.index);

const pay: { owner: string; amount: bigint; label: string }[] = [];
const t = new Tachi(keys.treasury);
const tSats = await t.sats();
console.log(`demo treasury  ${t.address}  ${tSats} sats`);
if (tSats < TREASURY_SATS / 3n) pay.push({ owner: owner(keys.treasury), amount: TREASURY_SATS, label: "demo treasury" });
for (const a of FLEET) {
  if (a.role === "ranker") continue; // rankers only sign, they never send transactions
  const s = await new Tachi(keys[a.label]).sats();
  console.log(`${a.label.padEnd(14)} ${String(s).padStart(8)} sats`);
  if (s < AGENT_MIN) pay.push({ owner: owner(keys[a.label]), amount: AGENT_TOPUP, label: a.label });
}

if (pay.length) {
  const need = pay.reduce((x, p) => x + p.amount, 0n);
  console.log(`\nSending ${need} sats to: ${pay.map((p) => p.label).join(", ")} (team key has ${await team.sats()})`);
  await team.send("fund", { to: team.address, data: "0x", pay: pay.map(({ owner, amount }) => ({ owner, amount })) });
} else {
  console.log("\nEveryone already has gas.");
}

writeFileSync(new URL("../vercel-env.txt", import.meta.url), `AGENT_KEYS=${JSON.stringify(keys)}\n`);
console.log(`
Saved vercel-env.txt. In Vercel → bindr → Settings → Environment Variables add:
  AGENT_KEYS     the text after "AGENT_KEYS=" in vercel-env.txt
  GROQ_API_KEY   your Groq key from .env
Then redeploy (or push). Never commit vercel-env.txt.`);
