/**
 * Moves faucet BTC from the team wallet into Tachi, producing a VTXO that pays EVM gas.
 *
 *   npm run deposit            # deposits 50,000 sats (enough for ~50M gas)
 *   DEPOSIT_SATS=100000 npm run deposit
 *
 * Steps (each one is saved to .tachi-deposit.json, so re-running resumes instead of repeating):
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
  signTachiTx,
  verifyVaultP2tr,
  vtxoIdFromDeposit,
  waitForVtxoCommit,
} from "@tachibtc/taurus-vault-core";
import { openWallet, readEnv } from "./wallet.js";

const TACHI = "https://rpc-signet.tachibtc.com";
const VALIDATORS = `${TACHI}/tachi_validators`;
const MEMPOOL = "https://mempool.space/signet/api";
const STATE = new URL("../.tachi-deposit.json", import.meta.url);
const amountSats = BigInt(process.env.DEPOSIT_SATS ?? "50000");

type State = { vaultAddress?: string; fundingTxid?: string; signedDepositHex?: string; vtxoId?: string; done?: boolean };
const state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const env = readEnv();
if (!env.MNEMONIC) throw new Error("No wallet yet: run `npm run wallet` first.");
const { rpc, wallet, key } = openWallet(env.MNEMONIC);

if (state.done) {
  console.log(`Already deposited. VTXO ${state.vtxoId}. Delete .tachi-deposit.json to make another deposit.`);
  process.exit(0);
}

// 1. Vault
const vault = await createVault({ network: "signet", userWallet: wallet, validators: { endpoint: VALIDATORS } });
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
  save();
  console.log(`Sent ${amountSats} sats to the vault: ${MEMPOOL.replace("/api", "")}/tx/${dep.txid}`);
}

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

// 4. Tachi DEPOSIT: sign once, cache, broadcast cached bytes, wait for the VTXO
const signer = {
  publicKey: Buffer.from(secp256k1.getPublicKey(key, true)),
  sign: (h: Uint8Array) => Buffer.from(secp256k1.sign(h, key).toCompactRawBytes()),
  signSchnorr: (h: Uint8Array) => Buffer.from(schnorr.sign(h, key)),
};
if (!state.signedDepositHex) {
  const nonce = await getAccountNonce(userXOnly, { baseUrl: TACHI });
  const signed = await signTachiTx(buildTachiTxDeposit({ userXOnly, amountSats, nonce }), signer);
  state.signedDepositHex = Buffer.from(encodeTachiTx(signed)).toString("hex");
  state.vtxoId = Buffer.from(vtxoIdFromDeposit(signed)).toString("hex");
  save(); // cached BEFORE broadcasting, so a crash can never lead to a second signature
}
try {
  // re-send the exact cached bytes; never re-sign
  await broadcastVtxoToTachiMempool(Buffer.from(state.signedDepositHex!, "hex"), { url: `${TACHI}/tachi_txBroadcastSync` });
} catch (e) {
  console.log(`Broadcast note: ${(e as Error).message} (fine if it was already accepted)`);
}
console.log(`Waiting for VTXO ${state.vtxoId} ...`);
await waitForVtxoCommit(Buffer.from(state.vtxoId!, "hex"), { baseUrl: TACHI, overallTimeoutMs: 180_000 });
state.done = true;
save();
console.log(`\nDone. ${amountSats} sats are now a Tachi VTXO owned by ${userXOnly.toString("hex")}.`);
console.log("Next: npm run deploy:signet");
