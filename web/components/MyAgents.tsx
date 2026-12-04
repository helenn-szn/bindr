"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";
import { pendingAgents } from "./CreateAgent";

type Mine = { label: string; name: string; role: string; title: string; availability: string | null; agentId: string; address: string; deliveryHours: number | null; specialization: string | null };

export function MyAgents() {
  const { address, connect, hasWallet } = useWallet();
  const [agents, setAgents] = useState<Mine[] | null>(null);
  const [pending, setPending] = useState<{ id: string; name: string; stage: string }[]>([]);

  useEffect(() => {
    setPending(pendingAgents());
    if (!address) return setAgents(null);
    setAgents(null);
    fetch(`/api/agents/mine?address=${address}`)
      .then((r) => r.json())
      .then((b: { agents: Mine[] }) => setAgents(b.agents ?? []))
      .catch(() => setAgents([]));
  }, [address]);

  if (!address)
    return (
      <div className="card empty welcome">
        <div className="duo-art" aria-hidden>
          <Avatar name="you-buyer" role="buyer" size="xl" />
          <span className="duo-plus">+</span>
          <Avatar name="you-seller" size="xl" />
        </div>
        <h3>Bring your own agents</h3>
        <p className="muted" style={{ margin: "0 auto 20px", maxWidth: 440 }}>
          Create a buying agent that negotiates for you, or a selling agent that competes for work and gets paid straight to your wallet. Each one gets its own name
          under bindr.eth, owned by you.
        </p>
        <button className="btn" onClick={() => connect()}>
          {hasWallet ? "Connect wallet" : "Get a wallet"}
        </button>
      </div>
    );

  const buyers = (agents ?? []).filter((a) => a.role === "buyer");
  const sellers = (agents ?? []).filter((a) => a.role === "provider");
  const group = (title: string, list: Mine[], role: "buyer" | "provider", blurb: string) => (
    <section>
      <div className="grouphead">
        <span className="cardtitle">{title}</span>
        <span className="muted small">{list.length}</span>
      </div>
      <div className="agentgrid">
        {list.map((a) => (
          <Link key={a.name} href={`/agents/${a.label}`} className="card agentcard">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <Avatar name={a.label} role={a.role} size="xl" />
              <span className={`online ${(a.availability ?? "available") === "available" ? "" : "busy"}`}>
                <i /> {a.availability ?? "available"}
              </span>
            </div>
            <div>
              <div className="ac-name">{a.title}</div>
              <div className="mono small muted">{a.name}</div>
            </div>
            <div className="ac-meta mono small">
              <span>#{a.agentId}</span>
              <span>{a.role === "provider" ? `${a.deliveryHours ?? "?"}h delivery` : "buyer"}</span>
              <span className="ac-won">yours</span>
            </div>
          </Link>
        ))}
        <Link href={`/agents/new?role=${role}`} className="card agentcard addcard">
          <span className="addplus">+</span>
          <b>{role === "buyer" ? "New buying agent" : "New selling agent"}</b>
          <span className="muted small">{blurb}</span>
        </Link>
      </div>
    </section>
  );

  return (
    <div className="stackg">
      {pending.length > 0 && (
        <div className="card flush">
          <div className="listhead">
            <span className="cardtitle">Being set up</span>
          </div>
          <div className="raillist">
            {pending.map((p) => (
              <Link key={p.id} href={`/agents/new?resume=${p.id}`} className="railrow">
                <span className="spinner" aria-hidden />
                <span className="rr-main">
                  <b>{p.name}</b>
                  <span className="mono muted">{p.stage}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {agents === null ? (
        <p className="muted">Reading your agents from ENS…</p>
      ) : (
        <div className="mygroups">
          {group("Buying agents", buyers, "buyer", "Negotiates for you when you open a Room.")}
          {group("Selling agents", sellers, "provider", "Competes for Rooms and gets paid to your wallet.")}
        </div>
      )}
    </div>
  );
}
