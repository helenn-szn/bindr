/** Copies the ABIs that agents, the coordinator and the dashboard need into abi/. Run after forge build. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

mkdirSync(new URL("../abi/", import.meta.url), { recursive: true });
for (const name of ["IBindr", "AgentRegistry", "EscrowToken", "Signatures"]) {
  const { abi } = JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8"));
  writeFileSync(new URL(`../abi/${name}.json`, import.meta.url), JSON.stringify(abi, null, 2));
  console.log(`abi/${name}.json`);
}
