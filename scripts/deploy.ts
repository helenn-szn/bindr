/**
 * Deploy Bindr to Tachi Signet.
 *
 *   cd contracts && forge build && cd ..
 *   DEPLOYER_KEY=<hex key owning signet VTXOs> npm run deploy:signet
 *
 * Ten deploys, about 4.9M gas in total: roughly 5,000-6,000 signet sats at gasPrice 1.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { encodeAbiParameters, type Hex } from "viem";
import { SIGNET, Tachi } from "./tachi.js";

const artifact = (name: string): Hex =>
  JSON.parse(readFileSync(new URL(`../contracts/out/${name}.sol/${name}.json`, import.meta.url), "utf8")).bytecode.object;

const key = process.env.DEPLOYER_KEY;
if (!key) throw new Error("Set DEPLOYER_KEY");
const tachi = new Tachi(key);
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
