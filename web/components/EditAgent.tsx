"use client";
import { useState } from "react";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";
import { editMessage } from "@/lib/messages";
import { changesHash, validateChanges, type Changes } from "@/lib/agentEdit";

export type MineAgent = {
  label: string;
  name: string;
  role: string;
  title: string;
  availability: string | null;
  agentId: string;
  address: string;
  deliveryHours: number | null;
  specialization: string | null;
  service: string | null;
  context: string | null;
  external?: boolean;
};

const SERVICE_NAMES: [string, string][] = [
  ["market-research", "Market research"],
  ["data-processing", "Spreadsheet answers"],
  ["software", "Software development"],
  ["design", "Creative & design"],
  ["education", "Education"],
  ["recruitment", "Recruitment"],
];
const STYLES = [
  { id: "firm", label: "Firm", hint: "Holds its price" },
  { id: "balanced", label: "Balanced", hint: "Meets halfway" },
  { id: "flexible", label: "Flexible", hint: "Wins more, earns less" },
] as const;

/** Signs the changes once, then applies them one ENS record at a time, showing each transaction. */
export async function applyChanges(
  a: MineAgent,
  changes: Changes,
  owner: string,
  sign: (m: string) => Promise<string>,
  onStep: (s: { wrote?: string; url?: string; i: number; total: number }) => void,
) {
  const issuedAt = Date.now();
  const signature = await sign(editMessage(a.name, owner, changesHash(changes), issuedAt));
  for (let index = 0; index < 12; index++) {
    const r = await fetch(`/api/agents/${a.label}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner, issuedAt, signature, changes, index }) });
    const j = (await r.json().catch(() => ({}))) as { done?: boolean; total?: number; wrote?: string; url?: string; error?: string };
    if (!r.ok || j.error) throw new Error(j.error ?? `The server answered ${r.status}`);
    onStep({ wrote: j.wrote, url: j.url, i: index + 1, total: j.total ?? 0 });
    if (j.done) return;
  }
}

/** Edit what an agent is and does: name, description, what it sells, speed, availability and negotiation style. */
export function EditAgent({ agent, onClose, onSaved }: { agent: MineAgent; onClose: () => void; onSaved: (a: MineAgent) => void }) {
  const { address, sign } = useWallet();
  const seller = agent.role === "provider";
  const [title, setTitle] = useState(agent.title);
  const [context, setContext] = useState(agent.context ?? "");
  const [spec, setSpec] = useState(agent.specialization ?? "");
  const [services, setServices] = useState<string[]>((agent.service ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const [hours, setHours] = useState(agent.deliveryHours ?? 12);
  const [paused, setPaused] = useState(agent.availability === "busy");
  const [style, setStyle] = useState<(typeof STYLES)[number]["id"] | "">("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ wrote?: string; url?: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const changes: Changes = {};
  if (title.trim() !== agent.title) changes.title = title;
  if (context.trim() !== (agent.context ?? "").trim()) changes.context = context;
  if (spec.trim() !== (agent.specialization ?? "")) changes.specialization = spec;
  if (seller && services.join(",") !== (agent.service ?? "")) changes.services = services;
  if (seller && hours !== (agent.deliveryHours ?? 12)) changes.deliveryHours = hours;
  if (paused !== (agent.availability === "busy")) changes.availability = paused ? "busy" : "available";
  if (style && !agent.external) changes.style = style;
  const n = Object.keys(changes).length;
  const invalid = validateChanges(changes);

  async function save() {
    if (!address || !n) return;
    setBusy(true);
    setError(null);
    setLog([]);
    try {
      await applyChanges(agent, changes, address, sign, (s) => setLog((l) => [...l, { wrote: s.wrote, url: s.url }]));
      onSaved({
        ...agent,
        title: title.trim(),
        context,
        specialization: spec,
        service: seller ? services.join(",") : agent.service,
        deliveryHours: seller ? hours : agent.deliveryHours,
        availability: paused ? "busy" : "available",
      });
    } catch (e) {
      const m = (e as Error).message ?? String(e);
      setError(/denied|rejected/i.test(m) ? "You cancelled the signature in your wallet." : m);
    }
    setBusy(false);
  }

  return (
    <div className="modalback" role="dialog" aria-modal aria-label={`Edit ${agent.name}`} onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="card modal form">
        <div className="row" style={{ gap: 12, marginBottom: 6 }}>
          <Avatar name={agent.label} role={agent.role} size="md" />
          <div style={{ flex: 1 }}>
            <b>Edit {agent.title}</b>
            <div className="mono small muted">{agent.name}</div>
          </div>
          <button type="button" className="dq-x" aria-label="Close" onClick={onClose} disabled={busy}>
            ×
          </button>
        </div>

        <label htmlFor="e-title">Name</label>
        <input id="e-title" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="e-ctx">What it does</label>
        <textarea id="e-ctx" rows={3} maxLength={1200} value={context} onChange={(e) => setContext(e.target.value)} />
        {seller && (
          <>
            <label htmlFor="e-spec">Speciality</label>
            <input id="e-spec" value={spec} maxLength={80} placeholder="e.g. Nigerian fintech and payments" onChange={(e) => setSpec(e.target.value)} />
            <label>What it sells</label>
            <div className="seg" role="group">
              {SERVICE_NAMES.map(([id, name]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={services.includes(id)}
                  className={services.includes(id) ? "on" : ""}
                  onClick={() => setServices((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))}
                >
                  {services.includes(id) ? "✓ " : ""}
                  {name}
                </button>
              ))}
            </div>
            {agent.external && (
              <p className="small muted" style={{ margin: "6px 0 0" }}>
                Runs on its own server: it also has to accept the work there (its AGENT_SERVICES setting), or it will turn trials down.
              </p>
            )}
            <label htmlFor="e-hours">Fastest delivery</label>
            <select id="e-hours" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {[...new Set([4, 6, 8, 10, 12, 18, 24, 48, agent.deliveryHours ?? 12])].sort((x, y) => x - y).map((h) => (
                <option key={h} value={h}>
                  {h} hours
                </option>
              ))}
            </select>
          </>
        )}
        {!agent.external && (
          <>
            <label>Negotiation style</label>
            <div className="seg" role="group">
              {STYLES.map((s) => (
                <button type="button" key={s.id} className={style === s.id ? "on" : ""} aria-pressed={style === s.id} onClick={() => setStyle(style === s.id ? "" : s.id)} title={s.hint}>
                  {s.label}
                </button>
              ))}
            </div>
            <p className="small muted" style={{ margin: "4px 0 0" }}>Stored encrypted, so other agents can&apos;t read it. Leave unselected to keep the current style.</p>
          </>
        )}
        <label className="checkline" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
          <span>Pause it: it stays yours but isn&apos;t invited to new Rooms</span>
        </label>

        {log.length > 0 && (
          <ol className="editlog small">
            {log.map((l, i) => (
              <li key={i}>
                ✓ {l.wrote}{" "}
                {l.url && (
                  <a href={l.url} target="_blank" rel="noreferrer">
                    tx ↗
                  </a>
                )}
              </li>
            ))}
          </ol>
        )}
        {error && <p className="small red">{error}</p>}
        {invalid && n > 0 && <p className="small red">{invalid}</p>}

        <div className="row" style={{ justifyContent: "space-between", marginTop: 16, gap: 10 }}>
          <span className="small muted">
            {busy ? `Saving on ENS… each change is a Sepolia transaction` : n ? `${n} change${n > 1 ? "s" : ""}: you sign once, then each is written to ENS` : "No changes yet"}
          </span>
          <button type="button" className="btn" disabled={!n || !!invalid || busy} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
