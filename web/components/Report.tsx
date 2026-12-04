"use client";
import { useMemo, useState } from "react";
import { keccak256, stringToHex } from "viem";

/** The delivered report: readable, downloadable (.md or PDF) and checked against the hash recorded on Tachi. */

type Block = { kind: "h1" | "h2" | "h3" | "p" | "ol" | "ul" | "code"; lines: string[]; lang?: string };

function parse(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", lines: [para.join(" ")] });
    para = [];
  };
  let code: string[] | null = null;
  let lang = "";
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (line.startsWith("```")) {
      if (code) {
        out.push({ kind: "code", lines: [code.join("\n")], lang });
        code = null;
      } else {
        flush();
        lang = line.slice(3).trim().toLowerCase();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (h) {
      flush();
      out.push({ kind: (["h1", "h2", "h3"] as const)[h[1].length - 1], lines: [h[2]] });
    } else if (ol || ul) {
      flush();
      const kind = ol ? "ol" : "ul";
      const last = out[out.length - 1];
      if (last?.kind === kind) last.lines.push((ol ?? ul)![1]);
      else out.push({ kind, lines: [(ol ?? ul)![1]] });
    } else para.push(line.trim());
  }
  flush();
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inlineHtml = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return <>{parts.map((p, i) => (/^\*\*.+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>))}</>;
}

function toHtml(blocks: Block[]) {
  return blocks
    .map((b) =>
      b.kind === "code" && b.lang === "svg"
        ? `<p><img alt="artwork" style="max-width:100%;border:1px solid #ddd;border-radius:8px" src="${svgUrl(b.lines[0])}"></p>`
        : b.kind === "code"
        ? `<pre>${esc(b.lines[0])}</pre>`
        : b.kind === "ol" || b.kind === "ul"
        ? `<${b.kind}>${b.lines.map((l) => `<li>${inlineHtml(l)}</li>`).join("")}</${b.kind}>`
        : `<${b.kind}>${inlineHtml(b.lines[0])}</${b.kind}>`,
    )
    .join("\n");
}

/** An SVG as an image URL: an <img> never runs scripts or loads anything the file links to. */
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function savePng(svg: string, name: string) {
  const img = new Image();
  img.onload = () => {
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg);
    const w0 = vb ? Number(vb[1]) : img.naturalWidth || 512;
    const h0 = vb ? Number(vb[2]) : img.naturalHeight || 512;
    const k = 1600 / Math.max(w0, h0);
    const c = document.createElement("canvas");
    c.width = Math.round(w0 * k);
    c.height = Math.round(h0 * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => b && saveBlob(b, name), "image/png");
  };
  img.src = svgUrl(svg);
}

/** Delivered artwork: shown as an image, downloadable as SVG (editable) or a large PNG. */
export function Artwork({ svg, name }: { svg: string; name: string }) {
  const [code, setCode] = useState(false);
  return (
    <figure className="artwork">
      <div className="artwork-frame">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={svgUrl(svg)} alt="Delivered artwork" />
      </div>
      <figcaption className="row artwork-bar">
        <button type="button" className="btn small" onClick={() => saveBlob(new Blob([svg], { type: "image/svg+xml" }), `${name}.svg`)}>
          Download SVG
        </button>
        <button type="button" className="btn small ghost" onClick={() => savePng(svg, `${name}.png`)}>
          Download PNG
        </button>
        <button type="button" className="btn small ghost" onClick={() => setCode((c) => !c)}>
          {code ? "Hide code" : "View code"}
        </button>
      </figcaption>
      {code && <pre className="reportcode mono">{svg}</pre>}
    </figure>
  );
}

export const reportHash = (report: string) => keccak256(stringToHex(report));
const fileName = (roomId?: string | null, winner?: string | null) =>
  `bindr-room-${roomId ?? "report"}${winner ? `-${winner.split(".")[0]}` : ""}`;

function download(report: string, roomId?: string | null, winner?: string | null) {
  const url = URL.createObjectURL(new Blob([report], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName(roomId, winner)}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a clean, printable copy; the browser's print dialog saves it as a PDF. */
function savePdf(report: string, meta: { roomId?: string | null; winner?: string | null; task?: string | null }) {
  const w = window.open("", "_blank");
  if (!w) return alertFallback(report, meta);
  const hash = reportHash(report);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName(meta.roomId, meta.winner))}</title>
<style>
  body { font: 11.5pt/1.6 -apple-system, "Segoe UI", Inter, Helvetica, Arial, sans-serif; color: #111; max-width: 680px; margin: 40px auto; padding: 0 24px; }
  .meta { font: 9pt ui-monospace, Menlo, Consolas, monospace; color: #555; border-bottom: 1px solid #ddd; padding-bottom: 12px; margin-bottom: 24px; }
  h1 { font-size: 20pt; margin: 0 0 12px; } h2 { font-size: 14pt; margin: 22px 0 8px; } h3 { font-size: 12pt; margin: 18px 0 6px; }
  p, li { margin: 0 0 8px; } .foot { margin-top: 32px; font: 8.5pt ui-monospace, Menlo, Consolas, monospace; color: #777; word-break: break-all; }
  @page { margin: 18mm; }
</style></head><body>
<div class="meta">Bindr${meta.roomId ? ` · Room #${esc(meta.roomId)}` : ""}${meta.winner ? ` · delivered by ${esc(meta.winner)}` : ""}${meta.task ? `<br>${esc(meta.task)}` : ""}</div>
${toHtml(parse(report))}
<div class="foot">keccak256 of this report: ${hash}<br>The same hash is recorded on Tachi Signet in the Room's deliver transaction.</div>
<script>window.onload = () => { window.focus(); window.print(); };</script>
</body></html>`);
  w.document.close();
}
const alertFallback = (report: string, meta: { roomId?: string | null; winner?: string | null }) => download(report, meta.roomId, meta.winner);

export function ReportActions({ report, roomId, winner, task, compact }: { report: string; roomId?: string | null; winner?: string | null; task?: string | null; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`reportbar ${compact ? "compact" : ""}`}>
      <button type="button" className="btn small" onClick={() => download(report, roomId, winner)}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
        </svg>
        Download .md
      </button>
      <button type="button" className="btn small ghost" onClick={() => savePdf(report, { roomId, winner, task })}>
        Save as PDF
      </button>
      {!compact && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() =>
            navigator.clipboard
              ?.writeText(report)
              .then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))
              .catch(() => {})
          }
        >
          {copied ? "Copied ✓" : "Copy text"}
        </button>
      )}
    </div>
  );
}

/** The full report, rendered, with its hash checked against Tachi when we know the on-chain value. */
export function Report({ report, roomId, winner, task, onChainHash }: { report: string; roomId?: string | null; winner?: string | null; task?: string | null; onChainHash?: string | null }) {
  const blocks = useMemo(() => parse(report), [report]);
  const hash = useMemo(() => reportHash(report), [report]);
  const match = onChainHash ? onChainHash.toLowerCase() === hash.toLowerCase() : null;
  return (
    <div className="card flush reportcard">
      <div className="reporthead">
        <div>
          <span className="cardtitle">Delivered report</span>
          <div className="small muted">{winner ? `by ${winner}` : ""}{roomId ? ` · Room #${roomId}` : ""}</div>
        </div>
        <ReportActions report={report} roomId={roomId} winner={winner} task={task} />
      </div>
      <article className="reportbody">
        {blocks.map((b, i) =>
          b.kind === "code" && b.lang === "svg" ? (
            <Artwork key={i} svg={b.lines[0]} name={fileName(roomId, winner)} />
          ) : b.kind === "code" ? (
            <pre key={i} className="reportcode mono">{b.lines[0]}</pre>
          ) : b.kind === "ol" ? (
            <ol key={i}>{b.lines.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ol>
          ) : b.kind === "ul" ? (
            <ul key={i}>{b.lines.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ul>
          ) : b.kind === "p" ? (
            <p key={i}><Inline text={b.lines[0]} /></p>
          ) : b.kind === "h1" ? (
            <h2 key={i}><Inline text={b.lines[0]} /></h2>
          ) : b.kind === "h2" ? (
            <h3 key={i}><Inline text={b.lines[0]} /></h3>
          ) : (
            <h4 key={i}><Inline text={b.lines[0]} /></h4>
          ),
        )}
      </article>
      <div className="reportfoot mono small">
        <span className={match === true ? "green" : match === false ? "red" : "muted"}>
          {match === true ? "✓ matches the hash recorded on Tachi" : match === false ? "✗ doesn't match the hash on Tachi" : "keccak256"}
        </span>
        <span className="muted reporthash">{hash}</span>
      </div>
    </div>
  );
}
