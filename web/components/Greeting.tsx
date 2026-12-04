"use client";
import { useEffect, useState } from "react";
import { useWallet } from "./Wallet";

export function Greeting() {
  const [part, setPart] = useState("Hello");
  const { address } = useWallet();
  useEffect(() => {
    const h = new Date().getHours();
    setPart(h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
  }, []);
  const who = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : null;
  return (
    <h1>
      {part}
      {who ? <span className="mono who"> {who}</span> : ""}
    </h1>
  );
}
