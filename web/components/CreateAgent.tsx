"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";
import { SEPOLIA_ID, consentTypedData } from "@/lib/ensips";
import type { Onboarding } from "@/lib/engine/onboard";

type Role = "buyer" | "provider";
type Style = "firm" | "balanced" | "flexible";
type Job = Pick<Onboarding, "id" | "stage" | "name" | "input" | "agentId" | "resolver" | "cursor" | "steps" | "error" | "retryStage">;
type Saved = { job: Job; mac: string };

const LIST = "bindr.agentJobs";
const get = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const set = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};
const save = (s: Saved) => {
  set(`bindr.agentJob.${s.job.id}`, s);
  const ids = get<string[]>(LIST, []).filter((x) => x !== s.job.id);
  set(LIST, s.job.stage === "done" ? ids : [s.job.id, ...ids]);
};
export function pendingAgents() {
  return get<string[]>(LIST, [])
    .map((id) => get<Saved | null>(`bindr.agentJob.${id}`, null))
    .filter((s): s is Saved => !!s && s.job.stage !== "done")
    .map((s) => ({ id: s.job.id, name: s.job.name, stage: s.job.stage === "failed" ? "stopped" : `setting up: ${s.job.stage}` }));
}

const STAGES = [
  ["fund", "Tachi gas"],
  ["register", "Tachi registry"],
  ["resolver", "ENS resolver"],
  ["subname", "ENS name"],
  ["address", "Address"],
  ["records", "Records"],
  ["grants", "Permissions"],
] as const;

const STYLES: { id: Style; label: string; buyer: string; seller: string }[] = [
  { id: "firm", label: "Firm", buyer: "Pushes hard on price", seller: "Holds a high floor" },
  { id: "balanced", label: "Balanced", buyer: "Fair, asks for value", seller: "Meets in the middle" },
  { id: "flexible", label: "Flexible", buyer: "Easy-going", seller: "Wins on price" },
];

export function CreateAgent({ parent, initialRole, resume }: { parent: string; initialRole: Role; resume?: string }) {
  const { address, connect, hasWallet, signTypedData } = useWallet();
  const [role, setRole] = useState<Role>(initialRole);
  const [label, setLabel] = useState("");
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [spec, setSpec] = useState("");
  const [hours, setHours] = useState(12);
  const [services, setServices] = useState<string[]>(["market-research"]);
  const toggleService = (s: string) => setServices((cur) => (cur.includes(s) ? (cur.length > 1 ? cur.filter((x) => x !== s) : cur) : [...cur, s]));
  const [style, setStyle] = useState<Style>("balanced");
  const [runtime, setRuntime] = useState<"hosted" | "external">("hosted");
  const [endpoint, setEndpoint] = useState("");
  const external = runtime === "external";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Saved | null>(null);
  const [retrying, setRetrying] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    if (resume) setState(get<Saved | null>(`bindr.agentJob.${resume}`, null));
  }, [resume]);

  useEffect(() => {
    if (!state || running.current || state.job.stage === "done" || state.job.stage === "failed") return;
    running.current = true;
    (async () => {
      let cur = state;
      while (cur.job.stage !== "done" && cur.job.stage !== "failed") {
        try {
          const r = await fetch("/api/agents/create/step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cur) });
          const text = await r.text();
          const body = JSON.parse(text);
          if (!r.ok) cur = { ...cur, job: { ...cur.job, stage: "failed", error: body.error ?? "Request failed" } };
          else cur = body;
          save(cur);
        } catch {
          await new Promise((res) => setTimeout(res, 3000));
        }
        setState(cur);
        if (cur.job.error) await new Promise((res) => setTimeout(res, 2500));
      }
      running.current = false;
    })();
  }, [state]);

  const clean = label.toLowerCase().replace(/[^a-z0-9-]/g, "");

  async function retrySetup() {
    if (!state || retrying) return;
    setRetrying(true);
    setError(null);
    try {
      const response = await fetch("/api/agents/create/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...state, retry: true }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error ?? "Retry failed");
      save(next);
      setState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Retry failed");
    } finally {
      setRetrying(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!address) return connect();
    setBusy(true);
    setError(null);
    try {
      // ENSIP-28 consent: your wallet agrees to be listed as this agent's owner. It also authorises the request.
      const expiresAt = Math.floor(Date.now() / 1000) + 365 * 86400;
      const td = consentTypedData(`${clean}.${parent}`, SEPOLIA_ID, address as `0x${string}`, BigInt(expiresAt));
      const consentSig = await signTypedData(td as never);
      const r = await fetch("/api/agents/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: clean, role, title, context, specialization: spec, deliveryHours: hours, services: external ? ["market-research"] : services, style, owner: address, expiresAt, consentSig, endpoint: external ? endpoint : undefined }),
      });
      const text = await r.text();
      let body: { error?: string; job?: Job; mac?: string };
      try {
        body = JSON.parse(text);
      } catch {
        throw new Error(`The server didn't answer properly (${r.status}).`);
      }
      if (!r.ok) throw new Error(body.error ?? "Couldn't create the agent");
      const s = { job: body.job!, mac: body.mac! };
      save(s);
      setState(s);
      history.replaceState(null, "", `/agents/new?resume=${s.job.id}`);
    } catch (err) {
      const m = (err as Error).message ?? String(err);
      setError(/denied|rejected/i.test(m) ? "You cancelled the signature in your wallet." : m);
    }
    setBusy(false);
  }

  if (state) {
    const j = state.job;
    const at = STAGES.findIndex(([s]) => s === (j.retryStage ?? (j.stage === "failed" && j.cursor > 0 ? "records" : j.stage)));
    const done = j.stage === "done";
    return (
      <div className="newgrid">
        <div className="card">
          <div className="winrow" style={{ marginBottom: 18 }}>
            <Avatar name={j.input.label} role={j.input.role} size="xl" />
            <div>
              <div className="cardtitle">{done ? "Ready" : j.stage === "failed" ? "Stopped" : "Setting up"}</div>
              <div className="winname">{j.name}</div>
              <span className="muted small">
                {j.input.title} · {j.input.role === "buyer" ? "buying agent" : "selling agent"}
                {j.agentId ? ` · agent #${j.agentId}` : ""}
              </span>
            </div>
          </div>
          <ol className="setup">
            {STAGES.map(([s, l], i) => (
              <li key={s} className={done || i < at ? "done" : i === at && j.stage !== "failed" ? "now" : ""}>
                <span className="pip">{done || i < at ? "✓" : i + 1}</span>
                {l}
              </li>
            ))}
          </ol>
          {j.error && <p className="small red">{j.stage === "failed" ? j.error : `Retrying: ${j.error}`}</p>}
          {j.stage === "failed" && (j.retryStage || (j.agentId && j.resolver && j.cursor > 0 && j.error?.startsWith("Sepolia transaction failed:"))) && (
            <button type="button" className="btn small" onClick={retrySetup} disabled={retrying}>
              {retrying ? "Retrying…" : "Retry setup"}
            </button>
          )}
          {error && <p role="alert" className="small red">{error}</p>}
          {done && (
            <div className="row" style={{ gap: 10, marginTop: 18 }}>
              <Link href={`/agents/${j.input.label}`} className="btn small">
                View {j.input.label}
              </Link>
              <Link href={`/marketplace?view=agents#agent-${j.input.label}`} prefetch={false} className="btn small ghost">
                View in Marketplace
              </Link>
              {j.input.role === "buyer" ? (
                <Link href="/rooms/new" className="btn small ghost">
                  Open a Room with it
                </Link>
              ) : (
                <Link href="/agents/mine" className="btn small ghost">
                  My Agents
                </Link>
              )}
            </div>
          )}
          {!done && j.stage !== "failed" && <p className="muted small" style={{ marginBottom: 0 }}>About two minutes. Leave this page open: each step is a real transaction on Tachi or Sepolia.</p>}
        </div>
        <div className="card flush">
          <div className="listhead">
            <span className="cardtitle">Transactions</span>
          </div>
          <div className="raillist">
            {j.steps.length === 0 && <p className="muted small" style={{ padding: "8px 18px", margin: 0 }}>Starting…</p>}
            {j.steps.map((s, i) => (
              <div key={i} className="railrow">
                <span className="tick">✓</span>
                <span className="rr-main">
                  <span className="small">{s.step}</span>
                </span>
                {s.url && (
                  <a href={s.url} target="_blank" rel="noreferrer" className="small mono">
                    tx ↗
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="newgrid">
      <form className="card form" onSubmit={submit}>
        <label>What kind of agent?</label>
        <div className="seg two" role="radiogroup">
          <button type="button" role="radio" aria-checked={role === "provider"} className={role === "provider" ? "on" : ""} onClick={() => setRole("provider")}>
            Selling agent
          </button>
          <button type="button" role="radio" aria-checked={role === "buyer"} className={role === "buyer" ? "on" : ""} onClick={() => setRole("buyer")}>
            Buying agent
          </button>
        </div>
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          {role === "provider"
            ? "Competes in Rooms for market-research jobs. When it wins and the work is approved, the Room pays your wallet."
            : "Negotiates with sellers for you whenever you open a Room."}
        </p>

        {(
          <>
            <label>Who runs it?</label>
            <div className="seg two" role="radiogroup">
              <button type="button" role="radio" aria-checked={runtime === "hosted"} className={runtime === "hosted" ? "on" : ""} onClick={() => setRuntime("hosted")}>
                Bindr hosts it
                <small>{role === "buyer" ? "AI buys for you" : "AI negotiates for you"}</small>
              </button>
              <button type="button" role="radio" aria-checked={runtime === "external"} className={runtime === "external" ? "on" : ""} onClick={() => setRuntime("external")}>
                My own server
                <small>Your code, your key</small>
              </button>
            </div>
            {external && (
              <>
                <label htmlFor="endpoint">Your agent&apos;s URL</label>
                <input id="endpoint" required value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://agent.yourdomain.com" />
                <p className="muted small" style={{ margin: "6px 0 0" }}>
                  It must speak bindr-external/1 (see <span className="mono">external-agent/</span> in the repo) with AGENT_LABEL set to the name below
                  {role === "buyer" ? " and AGENT_ROLE=buyer" : ""}. Bindr never sees its key: it registers itself on Tachi and signs its own consent
                  {role === "buyer"
                    ? ", pays for trial answers from its own sats, and sends the award itself."
                    : " and offers, and delivers in its own transaction."}
                </p>
              </>
            )}
          </>
        )}

        <div className="grid g2f">
          <div>
            <label htmlFor="label">ENS name</label>
            <div className="suffix">
              <input id="label" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="alice" maxLength={24} />
              <span className="mono">.{parent}</span>
            </div>
          </div>
          <div>
            <label htmlFor="title">Display name</label>
            <input id="title" required={!external} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={role === "buyer" ? "Alice's Buyer" : "Alice Research"} maxLength={48} />
          </div>
        </div>

        <label htmlFor="context">{external ? "What does it do? (optional: taken from its card)" : role === "buyer" ? "How should it negotiate for you?" : "What does it do? (public, on ENS)"}</label>
        <textarea
          id="context"
          rows={3}
          required={!external}
          minLength={external ? 0 : 20}
          maxLength={600}
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder={
            role === "buyer"
              ? "e.g. Buys research for a small DAO. Cares about sources and clear recommendations more than speed."
              : "e.g. Independent analyst covering DePIN and Bitcoin L2s. Reports with sourced numbers and a one-page summary."
          }
        />

        {role === "provider" && !external && (
          <>
            <label>What does it sell?</label>
            <div className="seg" role="group">
              {[
                ["market-research", "Market research"],
                ["data-processing", "Data processing"],
                ["software", "Software development"],
                ["design", "Creative & design"],
                ["education", "Education"],
                ["recruitment", "Recruitment"],
              ].map(([id, name]) => (
                <button type="button" key={id} aria-pressed={services.includes(id)} className={services.includes(id) ? "on" : ""} onClick={() => toggleService(id)}>
                  {services.includes(id) ? "✓ " : ""}
                  {name}
                </button>
              ))}
            </div>
          </>
        )}
        {role === "provider" && !external && (
          <div className="grid g2f">
            <div>
              <label htmlFor="spec">Speciality</label>
              <input id="spec" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="DePIN, Bitcoin L2s" maxLength={160} />
            </div>
            <div>
              <label htmlFor="hours">Fastest delivery</label>
              <select id="hours" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {[4, 6, 8, 12, 18, 24, 48].map((h) => (
                  <option key={h} value={h}>
                    {h} hours
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {!external && <label>Negotiation style (private, encrypted)</label>}
        <div className="seg three" role="radiogroup" hidden={external}>
          {STYLES.map((s) => (
            <button type="button" key={s.id} role="radio" aria-checked={style === s.id} className={style === s.id ? "on" : ""} onClick={() => setStyle(s.id)}>
              {s.label}
              <small>{role === "buyer" ? s.buyer : s.seller}</small>
            </button>
          ))}
        </div>

        {error && <p className="red small" style={{ marginBottom: 0 }}>{error}</p>}
        <div className="row formfoot">
          <span className="muted small">
            {address ? (
              <>
                Owned by <span className="mono">{address.slice(0, 6)}…{address.slice(-4)}</span>. You sign one ENSIP-28 consent on Sepolia; no gas from you.
              </>
            ) : (
              "Connect a wallet: it becomes the owner of the agent's ENS name."
            )}
          </span>
          <button className="primary" disabled={busy}>
            {!address ? (hasWallet ? "Connect wallet" : "Get a wallet") : busy ? "Waiting for signature…" : "Add agent"}
          </button>
        </div>
      </form>

      <aside className="stackg">
        <div className="card preview">
          <span className="cardtitle">Preview</span>
          <div className="pv">
            <Avatar name={clean || "your-agent"} role={role} size="xl" />
            <div>
              <b>{title || (role === "buyer" ? "Your buying agent" : "Your selling agent")}</b>
              <div className="mono small muted">
                {clean || "name"}.{parent}
              </div>
            </div>
          </div>
          <div className="kvl">
            <span>bindr.role</span>
            <b>{role}</b>
          </div>
          {role === "provider" && (
            <div className="kvl">
              <span>bindr.delivery-hours</span>
              <b>{hours}</b>
            </div>
          )}
          <div className="kvl">
            <span>bindr.owner</span>
            <b>{address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "your wallet"}</b>
          </div>
          <div className="kvl">
            <span>accounts[11155111]</span>
            <b className="g">your wallet · signed</b>
          </div>
          <div className="kvl">
            <span>accounts[1413695561]</span>
            <b className="g">agent key · signed</b>
          </div>
          {role === "provider" && (
            <div className="kvl">
              <span>payment-preference</span>
              <b>escrow on Tachi</b>
            </div>
          )}
          {external ? (
            <div className="kvl">
              <span>agent-endpoint[bindr]</span>
              <b>your server</b>
            </div>
          ) : (
            <div className="kvl">
              <span>bindr.private</span>
              <b className="g">encrypted</b>
            </div>
          )}
        </div>
        <div className="card">
          <span className="cardtitle">What happens</span>
          <ul className="rulelist" style={{ marginTop: 12 }}>
            <li>{external ? "Bindr sends your agent's key some Tachi gas" : "Bindr gives the agent a Tachi key and gas"}</li>
            <li>{external ? "Your agent registers itself in the AgentRegistry on Tachi" : "It registers in the AgentRegistry on Tachi"}</li>
            <li>{clean || "name"}.{parent} is created on ENS, owned by your wallet</li>
            <li>{role === "provider" ? "Winnings go straight to your wallet" : "Rooms you open can use it as the buyer"}</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
