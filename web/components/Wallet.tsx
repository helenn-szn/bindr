"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

/**
 * Wallet connection. Uses EIP-6963 so each installed wallet (MetaMask, Rabby, Phantom, Coinbase…) announces
 * itself and the person picks one, instead of every extension fighting over window.ethereum.
 * Falls back to window.ethereum for wallets that don't announce themselves.
 *
 * There is also a built-in demo wallet: a fresh key made in this browser and kept in localStorage, so anyone
 * (a judge, say) can open Rooms and create agents without an extension or their real wallet. It is a real key that
 * signs real messages; it just never holds anything of value. Visitors start on it automatically.
 */
type Eth = {
  request: (a: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (e: string, f: (x: unknown) => void) => void;
  removeListener?: (e: string, f: (x: unknown) => void) => void;
};
export type WalletOption = { id: string; name: string; icon?: string; provider: Eth; demo?: boolean };

const DEMO_KEY = "bindr.demoKey";
/** A throwaway in-browser wallet that answers the few EIP-1193 calls Bindr makes. */
function demoWallet(): WalletOption {
  let pk: `0x${string}` | null = null;
  try {
    pk = localStorage.getItem(DEMO_KEY) as `0x${string}` | null;
    if (!pk || !/^0x[0-9a-f]{64}$/i.test(pk)) {
      pk = generatePrivateKey();
      localStorage.setItem(DEMO_KEY, pk);
    }
  } catch {
    pk = pk ?? generatePrivateKey();
  }
  const account = privateKeyToAccount(pk);
  let chainId = "0xaa36a7"; // Sepolia
  const provider: Eth = {
    request: async ({ method, params = [] }) => {
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return [account.address];
        case "eth_chainId":
          return chainId;
        case "wallet_switchEthereumChain":
          chainId = (params[0] as { chainId: string }).chainId;
          return null;
        case "personal_sign":
          return account.signMessage({ message: { raw: params[0] as `0x${string}` } });
        case "eth_signTypedData_v4": {
          const td = JSON.parse(params[1] as string) as { domain: Record<string, unknown>; types: Record<string, { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> };
          const { EIP712Domain: _, ...types } = td.types;
          return account.signTypedData({ domain: td.domain, types, primaryType: td.primaryType, message: td.message } as never);
        }
        default:
          throw new Error(`The demo wallet can't do ${method}.`);
      }
    },
  };
  return { id: "demo", name: "Demo wallet", provider, demo: true };
}

type Info = { ensName: string | null; balance: string };
type Ctx = {
  address: string | null;
  info: Info | null;
  hasWallet: boolean;
  connecting: boolean;
  error: string | null;
  /** Wallets found in this browser, the demo wallet first. */
  wallets: WalletOption[];
  /** True while the connected account is the built-in demo wallet. */
  isDemo: boolean;
  /** Connect: with one wallet, asks it straight away; with several, pass the one the person picked. */
  connect: (id?: string) => Promise<void>;
  disconnect: () => void;
  refresh: () => void;
  clearError: () => void;
  /** Asks the wallet to sign a plain-text message (personal_sign). Free: no transaction. */
  sign: (message: string) => Promise<`0x${string}`>;
  /** EIP-712 signature (eth_signTypedData_v4). Switches the wallet to the domain's chain first if needed. */
  signTypedData: (td: { domain: { chainId: number } & Record<string, unknown>; types: Record<string, { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> }) => Promise<`0x${string}`>;
  /** Set by components that want the picker opened (e.g. a "Connect wallet" link inside a form). */
  pickerOpen: boolean;
  setPickerOpen: (v: boolean) => void;
};
const WalletCtx = createContext<Ctx>({
  address: null,
  info: null,
  hasWallet: false,
  connecting: false,
  error: null,
  wallets: [],
  isDemo: false,
  connect: async () => {},
  disconnect: () => {},
  refresh: () => {},
  clearError: () => {},
  sign: async () => {
    throw new Error("No wallet");
  },
  signTypedData: async () => {
    throw new Error("No wallet");
  },
  pickerOpen: false,
  setPickerOpen: () => {},
});
export const useWallet = () => useContext(WalletCtx);

const KEY = "bindr.wallet";
const KEY_ID = "bindr.walletId";
const store = (k: string, v: string | null) => {
  try {
    if (v) localStorage.setItem(k, v);
    else localStorage.removeItem(k);
  } catch {}
};
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

function friendly(e: unknown): string {
  const err = e as { code?: number; message?: string };
  if (err?.code === 4001 || /reject|denied|cancel/i.test(err?.message ?? "")) return "You cancelled the request in your wallet.";
  if (err?.code === -32002) return "Your wallet already has a request waiting. Open the wallet extension and approve or reject it.";
  if (/timed out/i.test(err?.message ?? "")) return "Your wallet didn't answer. Open the extension (it may be locked) and try again.";
  return err?.message?.slice(0, 160) ?? "Couldn't connect to the wallet.";
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timed out")), ms))]);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const active = useRef<Eth | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback((a: string | null) => {
    setInfo(null);
    if (!a) return;
    fetch(`/api/wallet?address=${a}`)
      .then((r) => r.json())
      .then((b) => setInfo(b))
      .catch(() => {});
  }, []);

  // Discover wallets (EIP-6963), plus window.ethereum as a fallback.
  useEffect(() => {
    const found = new Map<string, WalletOption>();
    found.set("demo", demoWallet());
    const publish = () => setWallets([...found.values()]);
    publish();
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent).detail as { info: { uuid: string; name: string; icon?: string; rdns?: string }; provider: Eth };
      if (!d?.provider) return;
      found.set(d.info.rdns ?? d.info.uuid, { id: d.info.rdns ?? d.info.uuid, name: d.info.name, icon: d.info.icon, provider: d.provider });
      publish();
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => {
      const legacy = (window as unknown as { ethereum?: Eth }).ethereum;
      if (legacy && found.size === 1) {
        found.set("injected", { id: "injected", name: "Browser wallet", provider: legacy });
        publish();
      }
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(t);
    };
  }, []);

  // Reconnect silently to the wallet used last time, if it still exposes the same account.
  // A first-time visitor (or one who never picked a wallet) starts on the demo wallet.
  useEffect(() => {
    if (active.current || wallets.length === 0) return;
    const rememberedId = read(KEY_ID);
    const remembered = read(KEY);
    if (!remembered || !rememberedId || rememberedId === "demo") {
      if (read("bindr.walletOff") === "1") return; // they disconnected on purpose
      const d = wallets.find((x) => x.demo)!;
      d.provider.request({ method: "eth_accounts" }).then((accs) => {
        const a = (accs as string[])[0];
        active.current = d.provider;
        setActiveId("demo");
        setAddress(a);
        store(KEY, a);
        store(KEY_ID, "demo");
        load(a);
      });
      return;
    }
    const w = wallets.find((x) => x.id === rememberedId);
    if (!w) return;
    w.provider
      .request({ method: "eth_accounts" })
      .then((accs) => {
        const a = (accs as string[])[0];
        if (a && a.toLowerCase() === remembered.toLowerCase()) {
          active.current = w.provider;
          setActiveId(w.id);
          setAddress(a);
          load(a);
        }
      })
      .catch(() => {});
  }, [wallets, load]);

  // Follow account switches in the active wallet.
  useEffect(() => {
    const p = active.current;
    if (!p?.on) return;
    const onChange = (accs: unknown) => {
      const a = (accs as string[])[0] ?? null;
      setAddress(a);
      store(KEY, a);
      load(a);
    };
    p.on("accountsChanged", onChange);
    return () => p.removeListener?.("accountsChanged", onChange);
  }, [address, load]);

  const connect = async (id?: string) => {
    setError(null);
    // (onClick={connect} passes the click event: only a string is a wallet id)
    const pick = typeof id === "string" ? id : undefined;
    // No extension installed: the demo wallet is the only choice, so use it straight away.
    const w = pick ? wallets.find((x) => x.id === pick) : wallets.length === 1 ? wallets[0] : undefined;
    if (!w) {
      setPickerOpen(true); // several wallets: let the person choose
      return;
    }
    setPickerOpen(false);
    setConnecting(true);
    try {
      const accs = (await withTimeout(w.provider.request({ method: "eth_requestAccounts" }), 60_000)) as string[];
      const a = accs[0] ?? null;
      if (!a) throw new Error("The wallet didn't share an account.");
      active.current = w.provider;
      setActiveId(w.id);
      setAddress(a);
      store(KEY, a);
      store(KEY_ID, w.id);
      store("bindr.walletOff", null);
      load(a);
    } catch (e) {
      setError(friendly(e));
    }
    setConnecting(false);
  };

  const disconnect = () => {
    active.current = null;
    setActiveId(null);
    setAddress(null);
    setInfo(null);
    store(KEY, null);
    store(KEY_ID, null);
    store("bindr.walletOff", "1");
  };

  const sign = async (message: string) => {
    const p = active.current;
    if (!p || !address) throw new Error("Connect a wallet first.");
    const hex = `0x${Array.from(new TextEncoder().encode(message), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    try {
      return (await withTimeout(p.request({ method: "personal_sign", params: [hex, address] }), 120_000)) as `0x${string}`;
    } catch (e) {
      throw new Error(friendly(e));
    }
  };

  const signTypedData: Ctx["signTypedData"] = async (td) => {
    const p = active.current;
    if (!p || !address) throw new Error("Connect a wallet first.");
    const want = `0x${td.domain.chainId.toString(16)}`;
    try {
      const now = (await p.request({ method: "eth_chainId" })) as string;
      if (now?.toLowerCase() !== want) await withTimeout(p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] }), 60_000);
    } catch (e) {
      throw new Error(`Switch your wallet to Sepolia and try again. (${friendly(e)})`);
    }
    const domainFields = Object.keys(td.domain).map((k) => ({ name: k, type: k === "chainId" ? "uint256" : k === "verifyingContract" ? "address" : "string" }));
    const payload = JSON.stringify({ domain: td.domain, types: { EIP712Domain: domainFields, ...td.types }, primaryType: td.primaryType, message: td.message }, (_, v) => (typeof v === "bigint" ? v.toString() : v));
    try {
      return (await withTimeout(p.request({ method: "eth_signTypedData_v4", params: [address, payload] }), 120_000)) as `0x${string}`;
    } catch (e) {
      throw new Error(friendly(e));
    }
  };

  return (
    <WalletCtx.Provider
      value={{
        address,
        info,
        hasWallet: wallets.length > 0,
        isDemo: activeId === "demo",
        connecting,
        error,
        wallets,
        connect,
        disconnect,
        refresh: () => load(address),
        clearError: () => setError(null),
        sign,
        signTypedData,
        pickerOpen,
        setPickerOpen,
      }}
    >
      {children}
    </WalletCtx.Provider>
  );
}
