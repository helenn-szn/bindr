// Makes this agent's own key. It never leaves your machine except into this agent's own Vercel settings.
// Prints AGENT_KEY for Vercel and saves it in .env.local (or the file you name) for local runs (git-ignored).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { secp256k1, schnorr } from "@noble/curves/secp256k1";
const N = secp256k1.CURVE.n;
let d;
// A second agent (say, a buyer) needs its own key: node scripts/keygen.mjs .env.buyer.local
const file = process.argv[2] ?? ".env.local";
const have = existsSync(file) ? readFileSync(file, "utf8").match(/^AGENT_KEY=0x([0-9a-f]{64})$/m) : null;
if (have) d = BigInt("0x" + have[1]);
else {
  do d = BigInt("0x" + randomBytes(32).toString("hex")) % N; while (d === 0n);
  // BIP-340: use the even-Y key, so the Tachi sender and the EIP-712 signer are the same address
  if (secp256k1.getPublicKey(d.toString(16).padStart(64, "0"), true)[0] === 3) d = N - d;
  writeFileSync(file, `${existsSync(file) ? readFileSync(file, "utf8") : ""}AGENT_KEY=0x${d.toString(16).padStart(64, "0")}\n`);
}
const key = `0x${d.toString(16).padStart(64, "0")}`;
console.log(`Agent x-only key: ${Buffer.from(schnorr.getPublicKey(key.slice(2))).toString("hex")}`);
console.log(`\nIn this agent's own Vercel project add:\n  AGENT_KEY   ${key}\n\nKeep it private. Bindr never needs it.`);
