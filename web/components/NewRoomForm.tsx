"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveJob, saveMyRoom } from "@/lib/local";
import { useWallet } from "./Wallet";

const PRIORITIES = [
  { id: "balanced", label: "Balanced" },
  { id: "quality", label: "Best quality" },
  { id: "price", label: "Lowest price" },
  { id: "speed", label: "Fastest" },
] as const;

export function NewRoomForm() {
  const router = useRouter();
  const { address, connect } = useWallet();
  const [task, setTask] = useState("");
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
      const r = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task, minPrice: min, maxPrice: max, maxDeliveryHours: hours, priority, owner: address ?? undefined }),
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
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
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
              <button type="button" className="linkbtn" onClick={connect}>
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
  );
}
