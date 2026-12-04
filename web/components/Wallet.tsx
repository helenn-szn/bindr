"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Eth = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown>; on?: (e: string, f: (x: unknown) => void) => void; removeListener?: (e: string, f: (x: unknown) => void) => void };
const eth = () => (typeof window !== "undefined" ? (window as unknown as { ethereum?: Eth }).ethereum : undefined);

type Info = { ensName: string | null; balance: string };
type Ctx = {
  address: string | null;
  info: Info | null;
  hasWallet: boolean;
  connecting: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
  refresh: () => void;
  /** Asks the wallet to sign a plain-text message (personal_sign). Free: no transaction. */
  sign: (message: string) => Promise<`0x${string}`>;
};
const WalletCtx = createContext<Ctx>({
  address: null,
  info: null,
  hasWallet: false,
  connecting: false,
  connect: async () => {},
  disconnect: () => {},
  refresh: () => {},
  sign: async () => {
    throw new Error("No wallet");
  },
});
export const useWallet = () => useContext(WalletCtx);

const KEY = "bindr.wallet";
const save = (a: string | null) => {
  try {
    if (a) localStorage.setItem(KEY, a);
    else localStorage.removeItem(KEY);
  } catch {}
};

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [hasWallet, setHasWallet] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const load = useCallback((a: string | null) => {
    setInfo(null);
    if (!a) return;
    fetch(`/api/wallet?address=${a}`)
      .then((r) => r.json())
      .then((b) => setInfo(b))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const w = eth();
    setHasWallet(!!w);
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(KEY);
    } catch {}
    if (!w || !remembered) return;
    // Reconnect silently only if the wallet still exposes the same account.
    w.request({ method: "eth_accounts" })
      .then((accs) => {
        const a = (accs as string[])[0];
        if (a && a.toLowerCase() === remembered!.toLowerCase()) {
          setAddress(a);
          load(a);
        } else save(null);
      })
      .catch(() => {});
    const onChange = (accs: unknown) => {
      const a = (accs as string[])[0] ?? null;
      setAddress(a);
      save(a);
      load(a);
    };
    w.on?.("accountsChanged", onChange);
    return () => w.removeListener?.("accountsChanged", onChange);
  }, [load]);

  const connect = async () => {
    const w = eth();
    if (!w) {
      window.open("https://rabby.io", "_blank", "noopener");
      return;
    }
    setConnecting(true);
    try {
      const accs = (await w.request({ method: "eth_requestAccounts" })) as string[];
      const a = accs[0] ?? null;
      setAddress(a);
      save(a);
      load(a);
    } catch {
      /* user closed the wallet prompt */
    }
    setConnecting(false);
  };

  const disconnect = () => {
    setAddress(null);
    setInfo(null);
    save(null);
  };

  const sign = async (message: string) => {
    const w = eth();
    if (!w || !address) throw new Error("Connect a wallet first.");
    const hex = `0x${Array.from(new TextEncoder().encode(message), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    return (await w.request({ method: "personal_sign", params: [hex, address] })) as `0x${string}`;
  };

  return (
    <WalletCtx.Provider value={{ address, info, hasWallet, connecting, connect, disconnect, refresh: () => load(address), sign }}>{children}</WalletCtx.Provider>
  );
}
