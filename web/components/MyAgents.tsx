"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";
import { pendingAgents } from "./CreateAgent";
import { EditAgent, applyChanges, type MineAgent } from "./EditAgent";

type Mine = MineAgent;
const SERVICE_SHORT: Record<string, string> = {
  "market-research": "Research",
  "data-processing": "Data processing",
  software: "Software",
  design: "Design",
  education: "Education",
  recruitment: "Recruitment",
};

export function MyAgents() {
  const { address, connect, hasWallet, sign } = useWallet();
  const [editing, setEditing] = useState<Mine | null>(null);
  const [working, setWorking] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const update = (a: Mine) => setAgents((cur) => (cur ?? []).map((x) => (x.name === a.name ? a : x)));
  async function quick(a: Mine, kind: "remove" | "restore" | "pause" | "resume") {
    if (!address) return;
    if (kind === "remove" && !window.confirm(`Remove ${a.name}? It stops being listed and invited to Rooms. Its history stays on-chain, and you can restore it later.`)) return;
    setWorking((w) => ({ ...w, [a.name]: kind === "remove" ? "Removing…" : kind === "restore" ? "Restoring…" : kind === "pause" ? "Pausing…" : "Resuming…" }));
    setNote(null);
    try {
      const changes = kind === "remove" ? { remove: true as const } : kind === "restore" ? { restore: true as const } : { availability: kind === "pause" ? ("busy" as const) : ("available" as const) };
      await applyChanges(a, changes, address, sign, () => {});
      update({ ...a, availability: kind === "remove" ? "removed" : kind === "pause" ? "busy" : "available", service: kind === "remove" ? "" : a.service });
      setNote(kind === "remove" ? `${a.title} removed. It no longer appears in Rooms or lists.` : null);
    } catch (e) {
      const m = (e as Error).message ?? String(e);
      setNote(/denied|rejected/i.test(m) ? "You cancelled the signature in your wallet." : m);
    }
    setWorking(({ [a.name]: _, ...rest }) => rest);
  }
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
          Add a buying agent that negotiates for you, or a selling agent that competes for work and gets paid straight to your wallet. Each one gets its own name
          under bindr.eth, owned by you.
        </p>
        <button className="btn" onClick={() => connect()}>
          {hasWallet ? "Connect wallet" : "Get a wallet"}
        </button>
      </div>
    );

  const active = (agents ?? []).filter((a) => a.availability !== "removed");
  const removed = (agents ?? []).filter((a) => a.availability === "removed");
  const buyers = active.filter((a) => a.role === "buyer");
  const sellers = active.filter((a) => a.role === "provider");
  const group = (title: string, list: Mine[], role: "buyer" | "provider", blurb: string) => (
    <section>
      <div className="grouphead">
        <span className="cardtitle">{title}</span>
        <span className="muted small">{list.length}</span>
      </div>
      <div className="agentgrid">
        {list.map((a) => {
          const paused = a.availability === "busy";
          const sells = (a.service ?? "").split(",").map((x) => x.trim()).filter(Boolean);
          return (
            <div key={a.name} className={`card agentcard mine ${paused ? "paused" : ""}`}>
              <Link href={`/agents/${a.label}`} className="mine-top">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <Avatar name={a.label} role={a.role} size="xl" />
                  <span className={`online ${paused ? "busy" : ""}`}>
                    <i /> {paused ? "paused" : "available"}
                  </span>
                </div>
                <div>
                  <div className="ac-name">{a.title}</div>
                  <div className="mono small muted">{a.name}</div>
                </div>
              </Link>
              {a.role === "provider" && (
                <div className="mine-sells">
                  {sells.length ? sells.map((x) => <span key={x} className="pill">{SERVICE_SHORT[x] ?? x}</span>) : <span className="small muted">Sells nothing yet</span>}
                </div>
              )}
              <div className="ac-meta mono small">
                <span>#{a.agentId}</span>
                <span>{a.role === "provider" ? `${a.deliveryHours ?? "?"}h delivery` : "buyer"}</span>
                {a.external && <span className="pill blue">own server</span>}
              </div>
              <div className="mine-actions">
                {working[a.name] ? (
                  <span className="small muted">
                    <span className="spinner" aria-hidden /> {working[a.name]} (sign, then ENS writes)
                  </span>
                ) : (
                  <>
                    <button type="button" className="btn small ghost" onClick={() => setEditing(a)}>
                      Edit
                    </button>
                    <button type="button" className="btn small ghost" onClick={() => quick(a, paused ? "resume" : "pause")}>
                      {paused ? "Resume" : "Pause"}
                    </button>
                    <button type="button" className="btn small ghost danger" onClick={() => quick(a, "remove")}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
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
      {note && <p className="small muted">{note}</p>}
      {removed.length > 0 && (
        <details className="card flush removedlist">
          <summary className="listhead">
            <span className="cardtitle">Removed agents</span>
            <span className="muted small">{removed.length}</span>
          </summary>
          <div className="raillist">
            {removed.map((a) => (
              <div key={a.name} className="railrow">
                <Avatar name={a.label} role={a.role} size="sm" />
                <span className="rr-main">
                  <b>{a.title}</b>
                  <span className="mono muted">{a.name}</span>
                </span>
                {working[a.name] ? (
                  <span className="small muted">{working[a.name]}</span>
                ) : (
                  <button type="button" className="btn small ghost" onClick={() => quick(a, "restore")}>
                    Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {editing && (
        <EditAgent
          agent={editing}
          onClose={() => setEditing(null)}
          onSaved={(a) => {
            update(a);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
