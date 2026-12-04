/**
 * Settles Rooms that stalled: a Room still Open after its negotiation deadline can be refunded by anyone
 * (Settlement.refund), returning the whole escrow to its refundTo. Skips the Attack Lab sandbox Room.
 *
 * Usage: npm run rooms:settle            (lists what it would do, sends nothing)
 *        npm run rooms:settle -- --send  (sends the refunds from the team key)
 */
import { readFileSync, existsSync } from "node:fs";
import { encodeFunctionData } from "viem";
import { Tachi } from "./tachi.js";
import { readEnv } from "./wallet.js";
import { ROUTER, bindrAbi, call, tx } from "./bindr.js";

const env = readEnv();
if (!env.TACHI_KEY) throw new Error("Run `npm run wallet` first.");
const team = new Tachi(env.TACHI_KEY);
const send = process.argv.includes("--send");
const sandboxFile = new URL("../runs/sandbox.json", import.meta.url);
const sandbox = existsSync(sandboxFile) ? String(JSON.parse(readFileSync(sandboxFile, "utf8")).roomId) : null;

const now = await team.chainTime();
const count = Number(await call<bigint>(team, ROUTER, bindrAbi, "roomCount"));
let todo = 0;
for (let id = 1; id <= count; id++) {
  const r = await call<{ status: number; cfg: { negotiationEnds: bigint; maxPrice: bigint; refundTo: string } }>(team, ROUTER, bindrAbi, "room", [BigInt(id)]);
  if (r.status !== 1) continue;
  if (String(id) === sandbox) {
    console.log(`Room ${id}: Open (Attack Lab sandbox, kept open on purpose)`);
    continue;
  }
  if (now <= r.cfg.negotiationEnds) {
    console.log(`Room ${id}: Open, still inside its negotiation window (ends in ${Number(r.cfg.negotiationEnds - now)}s)`);
    continue;
  }
  todo++;
  if (!send) {
    console.log(`Room ${id}: stalled, would refund ${r.cfg.maxPrice} to ${r.cfg.refundTo}`);
    continue;
  }
  const s = await team.send(`refund Room ${id}`, { to: ROUTER, data: encodeFunctionData({ abi: bindrAbi, functionName: "refund", args: [BigInt(id)] }) });
  console.log(`Room ${id}: refunded ${r.cfg.maxPrice} to ${r.cfg.refundTo}  ${tx(s.hash)}`);
}
if (!send && todo) console.log(`\n${todo} stalled Room(s). Re-run with --send to refund them:  npm run rooms:settle -- --send`);
if (!todo) console.log("\nNothing to settle.");
