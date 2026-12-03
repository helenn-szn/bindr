/**
 * Gives every agent its own Tachi gas.
 *
 *   npm run fund-agents               # 20,000 sats each (~20M gas, hundreds of demo runs)
 *   SATS_EACH=30000 npm run fund-agents
 *
 * The buyer awards, providers admit and deliver, evaluators vote: each sends its own Tachi
 * transaction, so each agent key needs VTXOs. One Tachi transaction from the team key creates
 * a VTXO for every agent (a Tachi transaction can pay out VTXOs to any key alongside its call).
 */
import { schnorr } from "@noble/curves/secp256k1";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { FLEET, keyAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC || !env.TACHI_KEY) throw new Error("Run `npm run wallet` and `npm run deposit` first.");
const each = BigInt(process.env.SATS_EACH ?? "20000");
const team = new Tachi(env.TACHI_KEY);

const pay = FLEET.map((a) => ({
  label: a.label,
  owner: Buffer.from(schnorr.getPublicKey(Buffer.from(keyAt(env.MNEMONIC!, a.index).slice(2), "hex"))).toString("hex"),
}));

// Skip agents that already hold enough
const todo: typeof pay = [];
for (const p of pay) {
  const { vtxos } = await team.client.getAddressVtxos(p.owner);
  const sats = vtxos.filter((v) => !v.spent && !v.locked).reduce((t, v) => t + BigInt(v.amount), 0n);
  console.log(`${p.label.padEnd(12)} ${String(sats).padStart(8)} sats`);
  if (sats < each / 2n) todo.push(p);
}
if (todo.length === 0) {
  console.log("\nEvery agent already has gas.");
  process.exit(0);
}

console.log(`\nTeam key has ${await team.sats()} sats. Sending ${each} to ${todo.length} agents...`);
// A no-op call to the team's own address carries the payouts.
await team.send(`fund ${todo.length} agents`, {
  to: team.address,
  data: "0x",
  pay: todo.map((p) => ({ owner: p.owner, amount: each })),
});
console.log("Done. Re-run to see balances.");
