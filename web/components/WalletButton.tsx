"use client";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "./Wallet";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function WalletButton() {
  const { address, info, connecting, connect, disconnect, wallets, error, clearError, pickerOpen, setPickerOpen, isDemo } = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setPickerOpen(false);
        clearError();
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [setPickerOpen, clearError]);

  if (!address)
    return (
      <div className="wallet" ref={ref}>
        <button className="walletbtn" onClick={() => (wallets.length > 1 ? setPickerOpen(!pickerOpen) : connect())} disabled={connecting}>
          {connecting ? "Check your wallet…" : "Connect wallet"}
        </button>
        {(pickerOpen || error) && (
          <div className="wmenu" role="menu">
            {pickerOpen && (
              <>
                <div className="cardtitle" style={{ marginBottom: 8 }}>Choose a wallet</div>
                {wallets.map((w) => (
                  <button key={w.id} className="wpick" onClick={() => connect(w.id)}>
                    {w.icon ? <img src={w.icon} alt="" width={22} height={22} /> : <span className={`wpick-ph ${w.demo ? "demo" : ""}`} />}
                    <span className="wpick-txt">
                      {w.name}
                      {w.demo && <small>No extension needed. A throwaway key in this browser.</small>}
                    </span>
                  </button>
                ))}
              </>
            )}
            {error && <p className="small red" style={{ margin: pickerOpen ? "10px 0 0" : 0 }}>{error}</p>}
          </div>
        )}
      </div>
    );

  return (
    <div className="wallet" ref={ref}>
      <button className="walletbtn on" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="wdot" />
        {isDemo && <span className="wdemo">demo</span>}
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
          <p className="small muted" style={{ margin: "10px 0 0" }}>
            {isDemo
              ? "This is a demo wallet: a throwaway key kept in this browser, so you can try everything without your own wallet. Rooms you open refund to it."
              : "Rooms you open send unused budget and refunds to this address."}
          </p>
          {isDemo && wallets.length > 1 && (
            <button className="secondary wfull" onClick={() => (disconnect(), setOpen(false), setPickerOpen(true))}>
              Use my own wallet
            </button>
          )}
          <button className="secondary wfull" onClick={() => (disconnect(), setOpen(false))}>
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
