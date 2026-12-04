"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { WalletProvider } from "./Wallet";

type Ctx = { collapsed: boolean; mobileOpen: boolean; toggle: () => void; close: () => void };
const ShellCtx = createContext<Ctx>({ collapsed: false, mobileOpen: false, toggle: () => {}, close: () => {} });
export const useShell = () => useContext(ShellCtx);

const KEY = "bindr.sidebar";

export function Shell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const path = usePathname();

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(KEY) === "collapsed");
    } catch {}
  }, []);
  useEffect(() => setMobileOpen(false), [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = () => {
    if (window.matchMedia("(max-width: 760px)").matches) return setMobileOpen((o) => !o);
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? "open" : "collapsed");
      } catch {}
      return !c;
    });
  };

  if (path === "/") return <WalletProvider>{children}</WalletProvider>; // the landing page has no sidebar

  return (
    <WalletProvider>
    <ShellCtx.Provider value={{ collapsed, mobileOpen, toggle, close: () => setMobileOpen(false) }}>
      <div className={`shell ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mopen" : ""}`}>
        <Sidebar />
        <div className="scrim" onClick={() => setMobileOpen(false)} aria-hidden />
        <div className="content">{children}</div>
      </div>
    </ShellCtx.Provider>
    </WalletProvider>
  );
}
