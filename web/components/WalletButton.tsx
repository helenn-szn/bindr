"use client";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "./Wallet";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function WalletButton() {
  const { address, info, hasWallet, connecting, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (!address)
    return (
      <button className="walletbtn" onClick={connect} disabled={connecting}>
        {connecting ? "Connecting…" : hasWallet ? "Connect wallet" : "Get a wallet"}
      </button>
    );

  return (
    <div className="wallet" ref={ref}>
      <button className="walletbtn on" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="wdot" />
        {info?.ensName ?? short(address)}
      </button>
      {open && (
        <div className="wmenu" role="menu">
          <div className="wrow">
            <span className="k">Address</span>
            <span className="v mono">{short(address)}</span>
          </div>
          {info?.ensName && (
            <div className="wrow">
              <span className="k">ENS</span>
              <span className="v">{info.ensName}</span>
            </div>
          )}
          <div className="wrow">
            <span className="k">Escrow returned to you</span>
            <span className="v mono">{info ? Number(info.balance).toLocaleString("en-US") : "…"}</span>
          </div>
          <p className="small muted" style={{ margin: "10px 0 0" }}>Rooms you open send unused budget and refunds to this address.</p>
          <button className="secondary wfull" onClick={() => (disconnect(), setOpen(false))}>
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
