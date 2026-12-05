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
import { DesignSpecEditor } from "./DesignSpecEditor";
import { EducationEditor } from "./EducationEditor";
import { RecruitEditor } from "./RecruitEditor";
import { EDUCATION_SERVICE, type EduKind, type EduSpec } from "@/lib/services/education";
import { RECRUIT_SERVICE, SAMPLE_RECRUIT, type RecruitSpec } from "@/lib/services/recruit";
import { FlowPicker, type FlowOption } from "./FlowPicker";
import { SOFTWARE_PRESETS, SOFTWARE_SERVICE, type SoftwareKind, type SoftwareSpec } from "@/lib/services/software";
import { DESIGN_SERVICE, SAMPLE_DESIGN, SAMPLE_IMAGE, type DesignKind, type DesignSpec } from "@/lib/services/design";
import { DATA_SERVICE, SAMPLE_QUERIES, sampleCsv, type DataSpec } from "@/lib/services/data";

const PRIORITIES = [
  { id: "balanced", label: "Balanced", w: { fit: 35, reputation: 30, price: 20, speed: 15 } },
  { id: "quality", label: "Best quality", w: { fit: 50, reputation: 30, price: 10, speed: 10 } },
  { id: "price", label: "Lowest price", w: { fit: 25, reputation: 20, price: 45, speed: 10 } },
  { id: "speed", label: "Fastest", w: { fit: 25, reputation: 20, price: 15, speed: 40 } },
] as const;
export type CrewMember = { label: string; name: string; title: string; availability: string | null; service?: string | null; people?: string | null };
/** Every kind of work a Room can buy, grouped for the dropdown. Each maps to a service sellers list on ENS. */
type Flow = FlowOption & { service: string; code?: SoftwareKind; design?: DesignKind; edu?: EduKind };
const FLOWS: Flow[] = [
  { icon: "research", short: "Reports on a market or topic", id: "research", group: "Research & data", label: "Market research", hint: "A written report on a market or topic, judged against what you asked for.", service: "market-research" },
  { icon: "data", short: "Exact answers from your spreadsheet", id: "data", group: "Research & data", label: "Spreadsheet answers", hint: "Totals, averages and top lists from your spreadsheet. Every answer is re-checked before payment.", service: DATA_SERVICE },
  { icon: "code", short: "A small tool that does one job", id: "code-generate", group: "Software development", label: "Code generation", hint: "A small piece of code that does one job. Paid only if it gets all your examples right.", service: SOFTWARE_SERVICE, code: "generate" },
  { icon: "debug", short: "Fix code that gives wrong answers", id: "code-debug", group: "Software development", label: "Debugging", hint: "Paste code that gives wrong answers. Paid only if the fixed code gets every example right.", service: SOFTWARE_SERVICE, code: "debug" },
  { icon: "api", short: "An endpoint: requests in, responses out", id: "code-api", group: "Software development", label: "API development", hint: "An API endpoint: requests in, responses out. Paid only if every request gets the right response.", service: SOFTWARE_SERVICE, code: "api" },
  { icon: "logo", short: "A logo in your colours", id: "design-logo", group: "Creative & design", label: "Logo design", hint: "A logo as a vector file (SVG) in your colours. Downloads as SVG or PNG.", service: DESIGN_SERVICE, design: "logo" },
  { icon: "image", short: "A vector illustration from your description", id: "design-image", group: "Creative & design", label: "Image generation", hint: "An illustration drawn as vector art (SVG) from your description. Downloads as SVG or PNG.", service: DESIGN_SERVICE, design: "image" },
  { icon: "brand", short: "Logo, palette, tagline and fonts", id: "design-brand", group: "Creative & design", label: "Branding", hint: "A brand kit: logo, colour palette, tagline and fonts.", service: DESIGN_SERVICE, design: "brand" },
  { icon: "edu", short: "What the evidence says, with sources", id: "edu-summary", group: "Education", label: "Research summary", hint: "A sourced summary of the evidence on an education question, with what it means for teaching.", service: EDUCATION_SERVICE, edu: "summary" },
  { icon: "lesson", short: "Objectives, activities, notes and a quiz", id: "edu-lesson", group: "Education", label: "Lesson plan & study materials", hint: "A lesson plan for your level: objectives, a timed outline, activities, study notes and a quiz with answers.", service: EDUCATION_SERVICE, edu: "lesson" },
  { icon: "people", short: "A fair shortlist from your candidates", id: "recruit", group: "Recruitment", label: "Candidate screening", hint: "Sellers rank your candidates against your must-haves. Names and personal details are hidden from them.", service: RECRUIT_SERVICE },
];
const presetFor = (k: SoftwareKind) => SOFTWARE_PRESETS.find((p) => p.kind === k)!.spec;

/** Prices are bitcoin, paid in sats on Tachi (1 BTC = 100,000,000 sats). The buyer can type in either unit. */
type Unit = "sats" | "BTC";
const SATS = 100_000_000;
const fmtBtc = (sats: number) => (sats / SATS).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
function MoneyInput({ id, sats, unit, onChange }: { id: string; sats: number; unit: Unit; onChange: (sats: number) => void }) {
  const [text, setText] = useState(unit === "sats" ? String(sats) : fmtBtc(sats));
  useEffect(() => setText(unit === "sats" ? String(sats) : fmtBtc(sats)), [unit]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="moneyin">
        <span className="money-sym" aria-hidden>
          ₿
        </span>
        <input
          id={id}
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.]/g, "");
            setText(t);
            const n = Number(t);
            if (Number.isFinite(n)) onChange(unit === "sats" ? Math.round(n) : Math.round(n * SATS));
          }}
        />
        <span className="money-unit">{unit}</span>
      </div>
      <span className="money-alt">{unit === "sats" ? `= ${fmtBtc(sats)} BTC` : `= ${sats.toLocaleString()} sats`}</span>
    </>
  );
}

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
  const [flowId, setFlowId] = useState<string>("research");
  const flow = FLOWS.find((f) => f.id === flowId)!;
  const service = flow.service;
  const [design, setDesign] = useState<DesignSpec>(SAMPLE_DESIGN);
  const isDesign = service === DESIGN_SERVICE;
  const [edu, setEdu] = useState<EduSpec>({ kind: "summary", topic: "", level: "Secondary school" });
  const isEdu = service === EDUCATION_SERVICE;
  const [recruit, setRecruit] = useState<RecruitSpec>(SAMPLE_RECRUIT);
  const isRecruit = service === RECRUIT_SERVICE;
  const pickFlow = (id: string) => {
    const f = FLOWS.find((x) => x.id === id)!;
    setFlowId(id);
    if (f.edu) setEdu((e) => ({ ...e, kind: f.edu! }));
    if (f.code && software.kind !== f.code && (software.kind ?? "generate") !== f.code) setSoftware(presetFor(f.code));
    if (f.design)
      setDesign((d) => {
        const untouched = [SAMPLE_DESIGN, SAMPLE_IMAGE].some((x) => x.name === d.name && x.brief === d.brief);
        if (untouched) return f.design === "image" ? SAMPLE_IMAGE : { ...SAMPLE_DESIGN, kind: f.design! };
        return { ...d, kind: f.design!, showName: f.design !== "image" };
      });
  };
  const [spec, setSpec] = useState<DataSpec>({ name: "sales.csv", csv: sampleCsv(), queries: SAMPLE_QUERIES });
  const isData = service === DATA_SERVICE;
  const isSoftware = service === SOFTWARE_SERVICE;
  const [software, setSoftware] = useState<SoftwareSpec>(presetFor("generate"));
  const sellers = crew.filter((a) => (a.service ?? "market-research").split(",").map((x) => x.trim()).includes(service));
  const [min, setMin] = useState(10_000);
  const [max, setMax] = useState(40_000);
  const [hours, setHours] = useState(24);
  const [unit, setUnit] = useState<Unit>("sats");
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
        body: JSON.stringify({ service, ...(isData ? { data: spec } : {}), ...(isSoftware ? { software } : {}), ...(isDesign ? { design } : {}), ...(isEdu ? { education: edu } : {}), ...(isRecruit ? { recruit } : {}), task, minPrice: min, maxPrice: max, maxDeliveryHours: hours, priority, owner: address ?? undefined, ...own }),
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
      <label htmlFor="flow">What are you buying?</label>
      <FlowPicker options={FLOWS} value={flowId} onChange={pickFlow} />
      <p className="small muted flowhint">{flow.hint}</p>
      {isEdu ? (
        <EducationEditor spec={edu} onChange={setEdu} />
      ) : isRecruit ? (
        <RecruitEditor spec={recruit} onChange={setRecruit} />
      ) : isDesign ? (
        <DesignSpecEditor spec={design} onChange={setDesign} />
      ) : isSoftware ? (
        <SoftwareSpecEditor key={flow.code} kind={flow.code!} spec={software} onChange={setSoftware} />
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
      <div className="pricehead">
        <span className="pricehead-t">Budget</span>
        <div className="unitseg" role="group" aria-label="Show prices in">
          {(["sats", "BTC"] as const).map((u) => (
            <button type="button" key={u} className={unit === u ? "on" : ""} aria-pressed={unit === u} onClick={() => setUnit(u)}>
              {u}
            </button>
          ))}
        </div>
      </div>
      <div className="grid g3f">
        <div>
          <label htmlFor="min">Minimum price</label>
          <MoneyInput id="min" sats={min} unit={unit} onChange={setMin} />
        </div>
        <div>
          <label htmlFor="max">Maximum price</label>
          <MoneyInput id="max" sats={max} unit={unit} onChange={setMax} />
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
