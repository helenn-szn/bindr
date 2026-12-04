"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { roomMessage } from "@/lib/messages";
import { useRouter } from "next/navigation";
import { saveJob, saveMyRoom } from "@/lib/local";
import { useWallet } from "./Wallet";
import { Avatar } from "./Avatar";
import { DataSpecEditor } from "./DataSpecEditor";
import { SoftwareSpecEditor } from "./SoftwareSpecEditor";
import { SAMPLE_SOFTWARE, SOFTWARE_SERVICE, type SoftwareSpec } from "@/lib/services/software";
import { DATA_SERVICE, SAMPLE_QUERIES, sampleCsv, type DataSpec } from "@/lib/services/data";

const PRIORITIES = [
  { id: "balanced", label: "Balanced", w: { fit: 35, reputation: 30, price: 20, speed: 15 } },
  { id: "quality", label: "Best quality", w: { fit: 50, reputation: 30, price: 10, speed: 10 } },
  { id: "price", label: "Lowest price", w: { fit: 25, reputation: 20, price: 45, speed: 10 } },
  { id: "speed", label: "Fastest", w: { fit: 25, reputation: 20, price: 15, speed: 40 } },
] as const;
export type CrewMember = { label: string; name: string; title: string; availability: string | null; service?: string | null; people?: string | null };
const SERVICES = [
  { id: "market-research", label: "Market research", hint: "A written report on a market or topic" },
  { id: DATA_SERVICE, label: "Spreadsheet answers", hint: "Totals, averages and top lists from your spreadsheet, double-checked" },
  { id: SOFTWARE_SERVICE, label: "A small tool", hint: "A bit of code that does one job, paid only if it works" },
] as const;

export function NewRoomForm({ crew }: { crew: CrewMember[] }) {
  const router = useRouter();
  const { address, connect, sign } = useWallet();
  const [myBuyers, setMyBuyers] = useState<{ name: string; label: string; title: string }[]>([]);
  const [buyer, setBuyer] = useState<string>("");
  useEffect(() => {
    setMyBuyers([]);
    setBuyer("");
    if (!address) return;
    fetch(`/api/agents/mine?address=${address}`)
      .then((r) => r.json())
      .then((b: { agents: { name: string; label: string; title: string; role: string }[] }) => {
        const list = (b.agents ?? []).filter((a) => a.role === "buyer");
        setMyBuyers(list);
        if (list[0]) setBuyer(list[0].name);
      })
      .catch(() => {});
  }, [address]);
  const [task, setTask] = useState("");
  const [service, setService] = useState<string>("market-research");
  const [spec, setSpec] = useState<DataSpec>({ name: "sales.csv", csv: sampleCsv(), queries: SAMPLE_QUERIES });
  const isData = service === DATA_SERVICE;
  const isSoftware = service === SOFTWARE_SERVICE;
  const [software, setSoftware] = useState<SoftwareSpec>(SAMPLE_SOFTWARE);
  const sellers = crew.filter((a) => (a.service ?? "market-research").split(",").map((x) => x.trim()).includes(service));
  const [min, setMin] = useState(10_000);
  const [max, setMax] = useState(40_000);
  const [hours, setHours] = useState(12);
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]["id"]>("balanced");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Using your own buying agent: one free signature proves you own it.
      let own: { buyer: string; buyerSig: string; issuedAt: number } | undefined;
      if (buyer && address) {
        const issuedAt = Date.now();
        own = { buyer, issuedAt, buyerSig: await sign(roomMessage(buyer, address, issuedAt)) };
      }
      const r = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service, ...(isData ? { data: spec } : {}), ...(isSoftware ? { software } : {}), task, minPrice: min, maxPrice: max, maxDeliveryHours: hours, priority, owner: address ?? undefined, ...own }),
      });
      const text = await r.text();
      let body: { error?: string; job?: { id: string; policy: { task: string }; startedAt: string }; mac?: string };
      try {
        body = JSON.parse(text);
      } catch {
        throw new Error(`The server didn't answer properly (${r.status}). Try again in a moment.`);
      }
      if (!r.ok) throw new Error(body.error ?? "Could not create the Room");
      const job = body.job!;
      saveJob(job.id, { job, mac: body.mac! });
      saveMyRoom({ jobId: job.id, task: job.policy.task, createdAt: job.startedAt });
      router.push(`/rooms/live/${job.id}`);
    } catch (err) {
      const m = (err as Error).message ?? String(err);
      setError(/denied|rejected/i.test(m) ? "You cancelled the signature in your wallet." : m);
      setBusy(false);
    }
  }

  const weights = PRIORITIES.find((p) => p.id === priority)!.w;
  return (
    <div className="newgrid">
    <form className="card form" onSubmit={submit}>
      <label>What are you buying?</label>
      <div className="svcpick" role="radiogroup">
        {SERVICES.map((s) => (
          <button type="button" key={s.id} role="radio" aria-checked={service === s.id} className={service === s.id ? "on" : ""} onClick={() => setService(s.id)}>
            <b>{s.label}</b>
            <small>{s.hint}</small>
          </button>
        ))}
      </div>
      {isSoftware ? (
        <SoftwareSpecEditor spec={software} onChange={setSoftware} />
      ) : isData ? (
        <DataSpecEditor spec={spec} onChange={setSpec} />
      ) : (
      <>
      <label htmlFor="task">What do you need done?</label>
      <textarea
        id="task"
        rows={4}
        required
        minLength={8}
        maxLength={400}
        placeholder="e.g. Market research report on the DePIN storage sector: market size, top 10 competitors, pricing, three entry strategies."
        value={task}
        onChange={(e) => setTask(e.target.value)}
      />
      </>
      )}
      <div className="grid g3f">
        <div>
          <label htmlFor="min">Minimum price</label>
          <input id="min" type="number" inputMode="numeric" min={1000} step={1000} value={min} onChange={(e) => setMin(Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="max">Maximum price (locked in escrow)</label>
          <input id="max" type="number" inputMode="numeric" min={2000} step={1000} value={max} onChange={(e) => setMax(Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="hours">Deliver within</label>
          <select id="hours" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[12, 18, 24, 48].map((h) => (
              <option key={h} value={h}>
                {h} hours
              </option>
            ))}
          </select>
        </div>
      </div>
      <label>Who negotiates for you?</label>
      <div className="buyerpick">
        <button type="button" className={buyer === "" ? "on" : ""} onClick={() => setBuyer("")}>
          <Avatar name="procurement" role="buyer" />
          <span>
            <b>Bindr&apos;s buyer</b>
            <small className="mono">procurement.bindr.eth</small>
          </span>
        </button>
        {myBuyers.map((b) => (
          <button type="button" key={b.name} className={buyer === b.name ? "on" : ""} onClick={() => setBuyer(b.name)}>
            <Avatar name={b.label} role="buyer" />
            <span>
              <b>{b.title}</b>
              <small className="mono">{b.name}</small>
            </span>
          </button>
        ))}
        {address && myBuyers.length === 0 && (
          <Link href="/agents/new?role=buyer" className="addbuyer">
            + Add your agent
          </Link>
        )}
      </div>

      <label>What matters most?</label>
      <div className="seg" role="radiogroup">
        {PRIORITIES.map((p) => (
          <button type="button" key={p.id} role="radio" aria-checked={priority === p.id} className={priority === p.id ? "on" : ""} onClick={() => setPriority(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {error && <p className="red small" style={{ marginBottom: 0 }}>{error}</p>}
      <div className="row formfoot">
        <span className="muted small">
          {max.toLocaleString("en-US")} is locked in escrow. Whatever the winner doesn&apos;t charge (or all of it, if the work is rejected) goes{" "}
          {address ? (
            <>
              to <span className="mono" style={{ whiteSpace: "nowrap", wordBreak: "normal" }}>{address.slice(0, 6)}…{address.slice(-4)}</span>.
            </>
          ) : (
            <>
              back to the treasury.{" "}
              <button type="button" className="linkbtn" onClick={() => connect()}>
                Connect a wallet
              </button>{" "}
              to receive it yourself.
            </>
          )}
        </span>
        <button className="primary" disabled={busy}>
          {busy ? "Opening…" : "Open Room"}
        </button>
      </div>
    </form>
    <aside className="stackg">
      <div className="card escrow">
        <span className="cardtitle">Escrow</span>
        <div className="bigsats">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="5" y="11" width="14" height="10" rx="2.5" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span>{(Number.isFinite(max) ? max : 0).toLocaleString("en-US")}</span>
          <small>sats</small>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Offers between {(Number.isFinite(min) ? min : 0).toLocaleString("en-US")} and {(Number.isFinite(max) ? max : 0).toLocaleString("en-US")} sats, delivered within {hours}h.
        </p>
      </div>
      <div className="card">
        <span className="cardtitle">How offers are scored</span>
        <div className="wbars">
          {(Object.entries(weights) as [string, number][]).map(([k, v]) => (
            <div key={k} className="wbar">
              <span className="wk">{k}</span>
              <span className="wt">
                <span style={{ width: `${v * 2}%` }} />
              </span>
              <span className="wv mono">{v}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <span className="cardtitle">Who&apos;ll compete</span>
        <div className="crewlist">
          {sellers.length === 0 && <p className="muted small" style={{ margin: 0 }}>Sellers are found on ENS when the Room opens.</p>}
          {sellers.map((a) => (
            <div key={a.name} className="crewline">
              <Avatar name={a.label} />
              <span>
                {a.title}
                <span className="muted mono small"> {a.name}</span>
                {a.people && <span className="pill blue" style={{ marginLeft: 6 }}>{a.people}</span>}
              </span>
              <span className={`online ${(a.availability ?? "available") === "available" ? "" : "busy"}`} title={a.availability ?? "available"}>
                <i />
              </span>
            </div>
          ))}
        </div>
      </div>
    </aside>
    </div>
  );
}
