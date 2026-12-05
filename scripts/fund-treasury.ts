/**
 * Tops up the demo treasury (the capped key the web app opens Rooms with) from the team key's Tachi gas.
 *
 *   npm run fund-treasury                 # sends 200,000 sats (or what the team key can spare)
 *   TREASURY_SATS=100000 npm run fund-treasury
 *
 * The treasury pays each Room's gas and keeps Bindr's own agents fuelled (buyer trials, evaluator votes).
 */
import { schnorr } from "@noble/curves/secp256k1";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { keyAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC || !env.TACHI_KEY) throw new Error("Run `npm run wallet` and `npm run deposit` first.");
const team = new Tachi(env.TACHI_KEY);
const treasury = Buffer.from(schnorr.getPublicKey(Buffer.from(keyAt(env.MNEMONIC, 13).slice(2), "hex"))).toString("hex");
const tclient = new Tachi(keyAt(env.MNEMONIC, 13));

const teamSats = await team.sats();
const before = await tclient.sats();
console.log(`Team key:  ${teamSats.toLocaleString("en-US")} sats`);
console.log(`Treasury:  ${before.toLocaleString("en-US")} sats`);
const want = BigInt(process.env.TREASURY_SATS ?? "200000");
const spare = teamSats - 20_000n; // keep some for the team's own ENS/Tachi admin transactions
const amount = want < spare ? want : spare;
if (amount < 5_000n) {
  console.log("\nThe team key can't spare enough. Deposit more first (see npm run deposit, DEPOSIT_INDEX for a new vault).");
  process.exit(1);
}
if (process.argv.includes("--dry")) {
  console.log(`\nWould send ${amount.toLocaleString("en-US")} sats to the treasury.`);
  process.exit(0);
}
const s = await team.send("fund treasury", { to: team.address, data: "0x", pay: [{ owner: treasury, amount }] });
console.log(`\nSent ${amount.toLocaleString("en-US")} sats to the treasury: ${s.url}`);
console.log(`Treasury now: ${(await tclient.sats()).toLocaleString("en-US")} sats`);
