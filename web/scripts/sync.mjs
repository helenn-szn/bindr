// Copies the public outputs of the root project (Room runs, deployment addresses, ABIs, ENS
// state) into web/data so the dashboard deploys on its own. Missing sources are skipped.
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
const root = new URL("../../", import.meta.url);
const out = new URL("../data/", import.meta.url);
mkdirSync(out, { recursive: true });
const copy = (from, to) => {
  const src = new URL(from, root);
  if (existsSync(src)) cpSync(src, new URL(to, out));
};
copy("deployments/tachi-signet.json", "deployments.json");
copy("abi/IBindr.json", "IBindr.json");
copy("abi/AgentRegistry.json", "AgentRegistry.json");
copy("ens-state.json", "ens-state.json");
const runs = new URL("runs/", root);
if (existsSync(runs)) {
  mkdirSync(new URL("runs/", out), { recursive: true });
  for (const f of readdirSync(runs)) if (f.endsWith(".json") && f !== "latest.json") copy(`runs/${f}`, `runs/${f}`);
}
console.log("synced data");
