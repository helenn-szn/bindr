/**
 * Creates (or re-opens) the team's Tachi wallet.
 *
 *   npm run wallet
 *
 * First run: generates a 12-word recovery phrase and saves it to .env (git-ignored).
 * Later runs: reads MNEMONIC from .env and shows the same wallet again.
 *
 * The address it prints comes from Tachi's own wallet library
 * (@tachibtc/taurus-wallet-aggregator, BIP-84 p2wpkh, m/84'/1'/0'/0/0 on Signet). It is
 * the address to paste into https://faucet.tachibtc.com/signet, and the one
 * `npm run deposit` spends from when it moves the BTC into Tachi.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { secp256k1 } from "@noble/curves/secp256k1";
import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
import { BitcoinCoreRpcClient, WalletAggregator } from "@tachibtc/taurus-wallet-aggregator";

export const SIGNET_BTC_RPC = "https://rpc-signet.tachibtc.com/";
export const USER_KEY_PATH = "m/84'/1'/0'/0/0";
const ENV = new URL("../.env", import.meta.url);
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

export function readEnv(): Record<string, string> {
  if (!existsSync(ENV)) return {};
  return Object.fromEntries(
    readFileSync(ENV, "utf8")
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

/** Tachi's wallet for this phrase on Signet, plus the matching private key. */
export function openWallet(mnemonic: string) {
  const rpc = new BitcoinCoreRpcClient({ url: SIGNET_BTC_RPC });
  const aggregator = WalletAggregator.fromMnemonic(mnemonic, { network: "signet", rpc });
  const wallet = aggregator.addAccount({ addressType: "p2wpkh" });
  const key = HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic)).derive(USER_KEY_PATH).privateKey!;
  return { rpc, aggregator, wallet, key };
}

// Run as a script (not when imported by deposit.ts)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = readEnv();
  const isNew = !env.MNEMONIC;
  const mnemonic = env.MNEMONIC ?? WalletAggregator.createNew({ network: "signet", rpc: new BitcoinCoreRpcClient({ url: SIGNET_BTC_RPC }) }).mnemonic;
  const { wallet, key } = openWallet(mnemonic);

  if (isNew) {
    const old = existsSync(ENV) ? readFileSync(ENV, "utf8") + "\n" : "";
    writeFileSync(
      ENV,
      old + ["# Bindr Tachi wallet. NEVER commit or share this file.", `MNEMONIC=${mnemonic}`, `TACHI_KEY=${hex(key)}`, ""].join("\n"),
      { mode: 0o600 },
    );
  }

  const pub = secp256k1.getPublicKey(key, true);
  console.log(isNew ? "New wallet created and saved to .env\n" : "Existing wallet loaded from .env\n");
  console.log("Paste this address into the faucet (faucet.tachibtc.com/signet):");
  console.log(`  ${wallet.receiveAddress}\n`);
  console.log(`Key path ${USER_KEY_PATH}`);
  console.log(`  public key  ${hex(pub)}   (safe to share)`);
  console.log(`  EVM address ${evmAddressFromPubKey(hex(pub))}   (msg.sender on Tachi)`);
  if (isNew) console.log("\nBack up the 12 words from .env in a password manager. Anyone with them controls these funds.");
}
