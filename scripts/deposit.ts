/**
 * Moves faucet BTC from the team wallet into Tachi, producing a VTXO that pays EVM gas.
 *
 *   npm run deposit            # deposits 50,000 sats (enough for ~50M gas)
 *   DEPOSIT_SATS=100000 npm run deposit
 *
 * Each Tachi vault takes one deposit. For another deposit, use a new vault with DEPOSIT_INDEX=1, 2, …: it
 * deposits under the wallet's next key, then moves the VTXO to the team key so everything else keeps working.
 *   $env:DEPOSIT_INDEX=1; $env:DEPOSIT_SATS=90000; npm run deposit
 *
 * Steps (each one is saved to .tachi-deposit.json (or .tachi-deposit-<index>.json), so re-running resumes instead of repeating):
 *   1. Build the team's vault from the wallet key and Tachi's Signet validator set.
 *   2. Send DEPOSIT_SATS from the wallet's tb1q address to the vault (a Bitcoin Signet tx).
 *   3. Wait for that tx to confirm.
 *   4. Sign a Tachi DEPOSIT once, cache the exact bytes, broadcast, wait for the VTXO.
 *      Tachi warns that re-signing a deposit on retry mints a second one, so a retry
 *      re-sends the cached bytes and never signs again.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1";
import {
  buildTachiTxDeposit,
  createVault,
  broadcastVtxoToTachiMempool,
  depositToVault,
  encodeTachiTx,
  getAccountNonce,
  getFeeEstimate,
  signTachiTx,
  verifyVaultP2tr,
  vtxoIdFromDeposit,
  waitForVtxoCommit,
} from "@tachibtc/taurus-vault-core";
import { openWallet, readEnv } from "./wallet.js";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";

const TACHI = "https://rpc-signet.tachibtc.com";
const VALIDATORS = `${TACHI}/tachi_validators`;
const MEMPOOL = "https://mempool.space/signet/api";
const INDEX = Number(process.env.DEPOSIT_INDEX ?? "0");
if (!Number.isInteger(INDEX) || INDEX < 0 || INDEX > 50) throw new Error("DEPOSIT_INDEX must be 0-50");
const STATE = new URL(INDEX ? `../.tachi-deposit-${INDEX}.json` : "../.tachi-deposit.json", import.meta.url);
let amountSats = BigInt(process.env.DEPOSIT_SATS ?? "50000");

type State = { vaultAddress?: string; fundingTxid?: string; signedDepositHex?: string; vtxoId?: string; done?: boolean; amountSats?: string };
const state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const env = readEnv();
if (!env.MNEMONIC) throw new Error("No wallet yet: run `npm run wallet` first.");
const opened = openWallet(env.MNEMONIC);
const { rpc, wallet } = opened;
const teamKey = opened.key;
// A new vault per deposit: vault N belongs to the wallet's receive key N (key 0 is the team key).
const key = INDEX ? HDKey.fromMasterSeed(mnemonicToSeedSync(env.MNEMONIC)).derive(`m/84'/1'/0'/0/${INDEX}`).privateKey! : teamKey;

if (state.done && (INDEX === 0 || (state as { swept?: boolean }).swept)) {
  console.log(`Already deposited. VTXO ${state.vtxoId}. For another deposit, use a new vault: $env:DEPOSIT_INDEX=${INDEX + 1}`);
  process.exit(0);
}

// 1. Vault
const vault = await createVault({ network: "signet", userWallet: wallet, userKeyIndex: INDEX, validators: { endpoint: VALIDATORS } });
verifyVaultP2tr(vault.p2tr);
const userXOnly = Buffer.from(vault.userKey.xOnly);
if (Buffer.from(schnorr.getPublicKey(key)).compare(userXOnly) !== 0) {
  throw new Error("Vault user key doesn't match the wallet key in .env; refusing to continue.");
}
if (state.vaultAddress && state.vaultAddress !== vault.p2tr.address) {
  throw new Error(`Vault address changed (${state.vaultAddress} -> ${vault.p2tr.address}). Tachi's validator set may have changed; ask Tachi before re-depositing.`);
}
state.vaultAddress = vault.p2tr.address;
save();
console.log(`Vault ${vault.p2tr.address}`);

// 2. Fund the vault on Bitcoin Signet (only once)
if (!state.fundingTxid) {
  await wallet.sync();
  const bal = wallet.info.balance;
  console.log(`Wallet ${wallet.receiveAddress} balance: ${JSON.stringify(bal, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`);
  const dep = await depositToVault({ vault, userWallet: wallet, rpc, amountSats, feeRateSatVb: 2, skipSync: true });
  state.fundingTxid = dep.txid;
  state.amountSats = amountSats.toString();
  save();
  console.log(`Sent ${amountSats} sats to the vault: ${MEMPOOL.replace("/api", "")}/tx/${dep.txid}`);
}

// The amount that actually reached the vault (saved at funding; older runs read it from the L1 tx)
if (state.amountSats) {
  amountSats = BigInt(state.amountSats);
} else if (process.env.DEPOSIT_SATS) {
  state.amountSats = amountSats.toString(); // the amount you sent earlier, given again explicitly
  save();
} else {
  const tx = await rpc.call<{ vout: { value: number; scriptPubKey: { address?: string } }[] }>("getrawtransaction", [state.fundingTxid, true]);
  const out = tx.vout.find((o) => o.scriptPubKey.address === vault.p2tr.address);
  if (!out) throw new Error(`Funding tx ${state.fundingTxid} has no output to the vault`);
  amountSats = BigInt(Math.round(out.value * 1e8));
  state.amountSats = amountSats.toString();
  save();
}
console.log(`Vault deposit: ${amountSats} sats`);

// 3. Wait for a confirmation (asks Tachi's Bitcoin RPC first, then two public explorers)
async function confirmations(txid: string): Promise<{ n: number; source: string } | { error: string }> {
  const errors: string[] = [];
  try {
    const tx = await rpc.call<{ confirmations?: number }>("getrawtransaction", [txid, true]);
    return { n: tx.confirmations ?? 0, source: "Tachi Bitcoin RPC" };
  } catch (e) {
    errors.push(`Tachi RPC: ${(e as Error).message}`);
  }
  for (const base of ["https://btc-signet.xverse.app", MEMPOOL]) {
    try {
      const res = await fetch(`${base}/tx/${txid}/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const st = (await res.json()) as { confirmed: boolean };
      return { n: st.confirmed ? 1 : 0, source: base };
    } catch (e) {
      errors.push(`${base}: ${(e as Error).message}`);
    }
  }
  return { error: errors.join(" | ") };
}
if (process.env.DEPOSIT_CONFIRMED === "1") {
  console.log("Skipping the confirmation check (DEPOSIT_CONFIRMED=1)");
} else {
  for (let i = 0; ; i++) {
    const c = await confirmations(state.fundingTxid!);
    if ("n" in c && c.n > 0) {
      console.log(`Confirmed (${c.n} confirmation${c.n > 1 ? "s" : ""}, checked via ${c.source})`);
      break;
    }
    if (i % 6 === 0) {
      console.log("error" in c ? `Couldn't check the confirmation: ${c.error}` : "Waiting for the Bitcoin Signet confirmation...");
      if ("error" in c) console.log("If an explorer shows it confirmed, re-run with DEPOSIT_CONFIRMED=1");
    }
    await sleep(10_000);
  }
}

// 4. Tachi DEPOSIT: sign once, cache, broadcast the cached bytes, wait for the VTXO.
//    A deposit the daemon REJECTED was never accepted, so only then is it safe to sign a new one.
const signer = {
  publicKey: Buffer.from(secp256k1.getPublicKey(key, true)),
  sign: (h: Uint8Array) => Buffer.from(secp256k1.sign(h, key).toCompactRawBytes()),
  signSchnorr: (h: Uint8Array) => Buffer.from(schnorr.sign(h, key)),
};
async function signDeposit() {
  const est = await getFeeEstimate({ baseUrl: TACHI });
  const feeSats = BigInt(Math.max(est.recommendedFeeSats, est.minFeeSats, 1));
  const nonce = await getAccountNonce(userXOnly, { baseUrl: TACHI });
  // The VTXO plus the fee add up to what was sent to the vault.
  const signed = await signTachiTx(buildTachiTxDeposit({ userXOnly, amountSats: amountSats - feeSats, nonce, feeSats }), signer);
  state.signedDepositHex = Buffer.from(encodeTachiTx(signed)).toString("hex");
  state.vtxoId = Buffer.from(vtxoIdFromDeposit(signed)).toString("hex");
  save(); // cached BEFORE broadcasting, so a crash can never lead to a second signature
  console.log(`Signed Tachi deposit: ${amountSats - feeSats} sats + ${feeSats} sats fee`);
}
if (!state.done && !state.signedDepositHex) await signDeposit();
for (let attempt = 0; !state.done; attempt++) {
  try {
    // re-send the exact cached bytes; never re-sign an envelope the daemon may have accepted
    await broadcastVtxoToTachiMempool(Buffer.from(state.signedDepositHex!, "hex"), { url: `${TACHI}/tachi_txBroadcastSync` });
    break;
  } catch (e) {
    const msg = (e as Error).message;
    if (/rejected/i.test(msg) && attempt === 0) {
      console.log(`Tachi rejected the cached deposit (${msg}). It was never accepted, so signing a new one.`);
      delete state.signedDepositHex;
      delete state.vtxoId;
      save();
      await signDeposit();
      continue;
    }
    console.log(`Broadcast note: ${msg} (fine if it was already accepted)`);
    break;
  }
}
if (!state.done) {
  console.log(`Waiting for VTXO ${state.vtxoId} ...`);
  await waitForVtxoCommit(Buffer.from(state.vtxoId!, "hex"), { baseUrl: TACHI, overallTimeoutMs: 180_000 });
  state.done = true;
  save();
  console.log(`\nDone. ${amountSats} sats are now a Tachi VTXO owned by ${userXOnly.toString("hex")}.`);
}
if (INDEX === 0) {
  console.log("Next: npm run deploy:signet");
} else {
  // Move the new VTXO to the team key, where fund-treasury and fund-agents look for gas.
  const { Tachi } = await import("./tachi.js");
  const from = new Tachi(Buffer.from(key).toString("hex"));
  const team = Buffer.from(schnorr.getPublicKey(teamKey)).toString("hex");
  const have = await from.sats();
  const s = await from.send("sweep to team", { to: from.address, data: "0x", pay: [{ owner: team, amount: have - 2_000n }] });
  (state as { swept?: boolean }).swept = true;
  save();
  console.log(`Moved ${(have - 2_000n).toLocaleString("en-US")} sats to the team key: ${s.url}`);
  console.log("Next: npm run fund-treasury");
}
