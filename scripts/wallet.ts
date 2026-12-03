/**
 * Creates (or re-opens) the team's Tachi deploy wallet.
 *
 *   npm run wallet
 *
 * First run: generates a 12-word recovery phrase and saves it to .env (git-ignored).
 * Later runs: reads MNEMONIC from .env and prints the same address again.
 *
 * It prints the Bitcoin Signet address to paste into https://faucet.tachibtc.com/signet.
 * The address is the standard BIP-86 Taproot address (m/86'/1'/0'/0/0), the same one
 * Sparrow, Xverse or Tachi's wallet would show for this phrase on Signet.
 *
 * Which key owns Tachi VTXOs depends on Tachi's deposit flow, so both are saved:
 *   TACHI_KEY_TWEAKED   the Taproot output key behind the tb1p address
 *   TACHI_KEY_INTERNAL  the untweaked key at the same path
 * The deploy script uses whichever one actually holds VTXOs.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { HDKey } from "@scure/bip32";
import { p2tr, TEST_NETWORK } from "@scure/btc-signer";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1";
import { evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";

const ENV = new URL("../.env", import.meta.url);
const PATH = "m/86'/1'/0'/0/0"; // BIP-86, coin type 1 = Bitcoin test networks (Signet)
const N = secp256k1.CURVE.n;
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

function readEnv(): Record<string, string> {
  if (!existsSync(ENV)) return {};
  return Object.fromEntries(
    readFileSync(ENV, "utf8")
      .split("\n")
      .filter((l) => l.includes("=") && !l.startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

/** BIP-341 key tweak with no script tree: d' = d (or n-d if P has odd y) + H_TapTweak(P_x) */
function tweakPrivateKey(priv: Uint8Array): Uint8Array {
  const pub = secp256k1.getPublicKey(priv, true);
  let d = BigInt("0x" + hex(priv));
  if (pub[0] === 3) d = N - d;
  const t = BigInt("0x" + hex(schnorr.utils.taggedHash("TapTweak", pub.slice(1))));
  const out = (d + t) % N;
  return Uint8Array.from(Buffer.from(out.toString(16).padStart(64, "0"), "hex"));
}

const env = readEnv();
let mnemonic = env.MNEMONIC;
const isNew = !mnemonic;
if (isNew) mnemonic = generateMnemonic(wordlist, 128);
if (!validateMnemonic(mnemonic!, wordlist)) throw new Error("MNEMONIC in .env is not a valid 12/24-word phrase");

const node = HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic!)).derive(PATH);
const internal = node.privateKey!;
const internalX = schnorr.getPublicKey(internal);
const tweaked = tweakPrivateKey(internal);
const tweakedX = schnorr.getPublicKey(tweaked);
const address = p2tr(internalX, undefined, TEST_NETWORK).address!; // tb1p...

// sanity check: the tweaked key is the key inside the address
if (hex(p2tr(internalX, undefined, TEST_NETWORK).tweakedPubkey) !== hex(tweakedX)) {
  throw new Error("tweak mismatch: refusing to save keys");
}

const evm = (k: Uint8Array) => evmAddressFromPubKey(hex(secp256k1.getPublicKey(k, true)));

if (isNew) {
  const lines = [
    "# Bindr Tachi deploy wallet. NEVER commit or share this file.",
    `MNEMONIC=${mnemonic}`,
    `TACHI_KEY_TWEAKED=${hex(tweaked)}`,
    `TACHI_KEY_INTERNAL=${hex(internal)}`,
    "",
  ];
  writeFileSync(ENV, (existsSync(ENV) ? readFileSync(ENV, "utf8") + "\n" : "") + lines.join("\n"), { mode: 0o600 });
}

console.log(isNew ? "New wallet created and saved to .env\n" : "Existing wallet loaded from .env\n");
console.log("Signet address for the faucet:");
console.log(`  ${address}\n`);
console.log("Tachi keys (public, safe to share with the Tachi team):");
console.log(`  tweaked  x-only ${hex(tweakedX)}  EVM ${evm(tweaked)}`);
console.log(`  internal x-only ${hex(internalX)}  EVM ${evm(internal)}`);
if (isNew) console.log("\nBack up the 12 words in .env somewhere safe (a password manager). Anyone with them controls these funds.");
