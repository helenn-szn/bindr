/**
 * Deploy Bindr to Tachi Signet.
 *
 *   cd contracts && forge build && cd ..
 *   npm run deploy:signet
 *
 * Uses the keys `npm run wallet` saved in .env and picks whichever one holds Tachi
 * VTXOs (or DEPLOYER_KEY if you set it).
 *
 * Ten deploys, about 4.9M gas in total: roughly 5,000-6,000 signet sats at gasPrice 1.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { encodeAbiParameters, type Hex } from "viem";
import { SIGNET, Tachi } from "./tachi.js";

const artifact = (name: string): Hex =>
  JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8")).bytecode.object;

const env: Record<string, string> = existsSync(new URL("../.env", import.meta.url))
  ? Object.fromEntries(
      readFileSync(new URL("../.env", import.meta.url), "utf8")
        .split("\n")
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
    )
  : {};
const candidates = [process.env.DEPLOYER_KEY, env.TACHI_KEY_TWEAKED, env.TACHI_KEY_INTERNAL].filter(Boolean) as string[];
if (candidates.length === 0) throw new Error("No key: run `npm run wallet` first, or set DEPLOYER_KEY");

let funded: Tachi | undefined;
for (const k of candidates) {
  const t = new Tachi(k);
  const sats = await t.sats();
  console.log(`key ${t.owner.slice(0, 12)}…  ${sats} sats in VTXOs`);
  if (sats > 0n && !funded) funded = t;
}
if (!funded) throw new Error("None of the keys holds Tachi VTXOs yet. Claim from the faucet, then deposit into Tachi.");
const tachi: Tachi = funded;
console.log(`Deployer ${tachi.address}, ${await tachi.sats()} sats available\n`);

async function deploy(name: string, args: Hex = "0x") {
  const r = await tachi.send(`deploy ${name}`, { data: (artifact(name) + args.slice(2)) as Hex });
  if (!r.contract_address) throw new Error(`${name}: receipt has no contract address`);
  return { address: r.contract_address as Hex, tx: r.hash, gas: r.gas_used };
}

const signatures = await deploy("Signatures");
const modules = {
  opening: await deploy("Opening"),
  admission: await deploy("Admission"),
  rules: await deploy("Rules"),
  awarding: await deploy("Awarding"),
  settlement: await deploy("Settlement"),
  reader: await deploy("Reader"),
};
const order = [modules.opening, modules.admission, modules.rules, modules.awarding, modules.settlement, modules.reader];
const bindr = await deploy(
  "Bindr",
  encodeAbiParameters(
    [{ type: "address" }, { type: "address[6]" }],
    [signatures.address, order.map((m) => m.address) as [Hex, Hex, Hex, Hex, Hex, Hex]],
  ),
);
const registry = await deploy("AgentRegistry");
const token = await deploy("EscrowToken");

const record = {
  network: "tachi-signet",
  chainId: `0x${SIGNET.chainId.toString(16)}`,
  explorer: SIGNET.explorer,
  deployer: tachi.address,
  at: new Date().toISOString(),
  Bindr: bindr,
  AgentRegistry: registry,
  EscrowToken: token,
  Signatures: signatures,
  modules,
};
mkdirSync(new URL("../deployments/", import.meta.url), { recursive: true });
writeFileSync(new URL("../deployments/tachi-signet.json", import.meta.url), JSON.stringify(record, null, 2));
console.log(`\nBindr router: ${bindr.address}\nSaved deployments/tachi-signet.json`);
