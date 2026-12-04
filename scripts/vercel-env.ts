/**
 * Writes vercel-env.txt (git-ignored) with every secret the website needs, one per line:
 *
 *   AGENT_KEYS      keys for Bindr's own agents and the capped demo treasury
 *   ENS_REGISTRAR_KEY  a scoped key that may only register new names under bindr.eth (npm run ens:registrar)
 *   AGENT_MASTER    a random secret from which each person's agent gets its own Tachi key
 *
 * AGENT_MASTER is generated once and kept in .env: change it and people's agents lose their keys.
 * Usage: npm run vercel:env
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { readEnv } from "./wallet.js";
import { FLEET, keyAt } from "./fleet.js";

const env = readEnv();
if (!env.MNEMONIC) throw new Error("Run `npm run wallet` first.");
const M = env.MNEMONIC;
const keys: Record<string, string> = { treasury: keyAt(M, 13) };
for (const a of FLEET) keys[a.label] = keyAt(M, a.index);

let master = env.AGENT_MASTER;
if (!master) {
  master = randomBytes(32).toString("hex");
  appendFileSync(new URL("../.env", import.meta.url), `\nAGENT_MASTER=${master}\n`);
  console.log("Generated AGENT_MASTER and saved it in .env (keep it: it's what people's agent keys come from).");
}

writeFileSync(
  new URL("../vercel-env.txt", import.meta.url),
  [`AGENT_KEYS=${JSON.stringify(keys)}`, `ENS_REGISTRAR_KEY=${keyAt(M, 20)}`, `AGENT_MASTER=${master}`].join("\n") + "\n",
);
console.log(`
Saved vercel-env.txt. In Vercel → bindr → Settings → Environment Variables, add (or update) each one.
Name on the left of "=", value on the right (paste only the part after "="):
  AGENT_KEYS       (you already have this one)
  ENS_REGISTRAR_KEY  scoped key (run npm run ens:registrar once first)
  AGENT_MASTER     new
Then redeploy. Never commit vercel-env.txt or share these values.`);
