"use client";
import { useMemo, useState } from "react";
import { keccak256, stringToHex } from "viem";
import { codeTokens, JavaScriptTokens } from "./JavaScriptTokens";

/** The delivered report: readable, downloadable (.md or PDF) and checked against the hash recorded on Tachi. */

type Block = { kind: "h1" | "h2" | "h3" | "p" | "ol" | "ul" | "code"; lines: string[]; lang?: string };

const codeHtml = (source: string, language = "") => codeTokens(source, language)
  .map(({ text, color }) => color ? `<span class="js-${color}">${esc(text)}</span>` : esc(text)).join("");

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
    } else if (/^_.+_$/.test(line.trim())) {
      // a note on its own line (how an answer was checked) stays its own paragraph
      flush();
      out.push({ kind: "p", lines: [line.trim()] });
    } else para.push(line.trim());
  }
  flush();
  return out;
}

/** "- Ikeja: **1,913,249**" lines: a list that reads better as a two-column table. */
const KV = /^(.+?):\s*\*\*(.+)\*\*$/;
const isKv = (b: Block) => b.kind === "ul" && b.lines.length > 1 && b.lines.every((l) => KV.test(l));
/** A paragraph wrapped in _underscores_ is a note (e.g. how an answer was checked). */
const isNote = (b: Block) => b.kind === "p" && /^_.+_$/.test(b.lines[0]);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inlineHtml = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|\s)_(.+?)_(?=\s|$|[.,;:])/g, "$1<i>$2</i>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|(?:^|(?<=\s))_[^_]+_(?=\s|$|[.,;:]))/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\*\*.+\*\*$/.test(p) ? (
          <b key={i}>{p.slice(2, -2)}</b>
        ) : /^`.+`$/.test(p) ? (
          <code key={i}>{p.slice(1, -1)}</code>
        ) : /^_.+_$/.test(p) ? (
          <i key={i}>{p.slice(1, -1)}</i>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/** The report body for print: sections as blocks, key/value lists as tables, artwork as images, the JSON tucked away. */
function toPrintHtml(blocks: Block[]) {
  const out: string[] = [];
  let open = false;
  const close = () => open && (out.push("</section>"), (open = false));
  blocks.forEach((b, i) => {
    if (b.kind === "h1") return; // the title is in the header
    if (b.kind === "h2") {
      close();
      const machine = /machine-readable/i.test(b.lines[0]);
      out.push(`<section class="${machine ? "sec machine" : "sec"}"><h2>${inlineHtml(b.lines[0])}</h2>`);
      open = true;
      return;
    }
    if (b.kind === "p" && /^_.+_$/.test(b.lines[0].trim()) && blocks[i - 1]?.kind === "h2") {
      out.push(`<div class="checked">Checked as: ${esc(b.lines[0].trim().slice(1, -1))}</div>`);
      return;
    }
    if (isKv(b)) {
      out.push(
        `<table class="kv">${b.lines
          .map((l) => {
            const m = KV.exec(l)!;
            return `<tr><td>${inlineHtml(m[1])}</td><td class="num">${esc(m[2])}</td></tr>`;
          })
          .join("")}</table>`,
      );
      return;
    }
    if (b.kind === "ol") {
      out.push(`<ol class="rank">${b.lines.map((l) => `<li>${inlineHtml(l)}</li>`).join("")}</ol>`);
      return;
    }
    if (b.kind === "p" && /^\*\*[^*]+\*\*$/.test(b.lines[0].trim())) {
      out.push(`<div class="big">${esc(b.lines[0].trim().slice(2, -2))}</div>`);
      return;
    }
    if (b.kind === "code" && b.lang === "svg") {
      out.push(`<figure class="art"><img alt="artwork" src="${svgUrl(b.lines[0])}"></figure>`);
      return;
    }
    if (b.kind === "code") {
      out.push(`<pre class="${b.lang === "json" ? "json" : "code"}">${codeHtml(b.lines[0], b.lang)}</pre>`);
      return;
    }
    out.push(toHtml([b]));
  });
  close();
  return out.join("\n");
}

function toHtml(blocks: Block[]) {
  return blocks
    .map((b) =>
      isKv(b)
        ? `<table class="kv">${b.lines.map((l) => { const m = KV.exec(l)!; return `<tr><td>${inlineHtml(m[1])}</td><td>${esc(m[2])}</td></tr>`; }).join("")}</table>`
        : isNote(b)
        ? `<p class="note">${inlineHtml(b.lines[0].slice(1, -1))}</p>`
        : b.kind === "code" && b.lang === "json"
        ? `<div class="json"><pre>${codeHtml(b.lines[0], b.lang)}</pre></div>`
        : b.kind === "code" && b.lang === "svg"
        ? `<p><img alt="artwork" style="max-width:100%;border:1px solid #ddd;border-radius:8px" src="${svgUrl(b.lines[0])}"></p>`
        : b.kind === "code"
        ? `<pre>${codeHtml(b.lines[0], b.lang)}</pre>`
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
      {code && <pre className="reportcode mono"><JavaScriptTokens source={svg} language="svg" /></pre>}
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
  w.document.write(printHtml(report, meta));
  w.document.close();
}

/** The printable report as one HTML document (also used to check the layout without a browser). */
export function printHtml(report: string, meta: { roomId?: string | null; winner?: string | null; task?: string | null }, autoPrint = true) {
  const hash = reportHash(report);
  const blocks = parse(report);
  const title = blocks.find((b) => b.kind === "h1")?.lines[0] ?? "Delivery report";
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const by = meta.winner ?? (/Delivered by ([\w.-]+)/.exec(report)?.[1] || "");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName(meta.roomId, meta.winner))}</title>
<style>
.js-keyword{color:#a51f38}.js-value{color:#7d5700}.js-string{color:#176838}.js-comment{color:#526173}
  :root { --ink: #0b1620; --muted: #5b6b7b; --line: #e3e9ef; --soft: #f5f8fa; --green: #12a150; --green-soft: #e7f7ee; }
  * { box-sizing: border-box; }
  html, body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font: 10.5pt/1.55 Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: var(--ink); background: #fff; }
  .page { max-width: 720px; margin: 0 auto; padding: 36px 28px 28px; }
  .top { display: flex; align-items: center; justify-content: space-between; padding-bottom: 14px; border-bottom: 2px solid var(--ink); }
  .brand { display: flex; align-items: center; gap: 8px; font: 700 13pt Inter, sans-serif; letter-spacing: -.01em; }
  .mark { width: 22px; height: 22px; border-radius: 6px; background: #2ee07f; display: grid; place-items: center; color: #04100a; font: 800 12px Inter, sans-serif; }
  .doc { font: 600 8pt ui-monospace, Menlo, Consolas, monospace; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
  h1 { font-size: 22pt; line-height: 1.15; letter-spacing: -.02em; margin: 22px 0 6px; }
  .lede { color: var(--muted); margin: 0 0 16px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-bottom: 8px; }
  .meta div { padding: 9px 12px; border-right: 1px solid var(--line); }
  .meta div:last-child { border-right: 0; }
  .meta span { display: block; font: 600 7pt ui-monospace, Menlo, Consolas, monospace; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin-bottom: 2px; }
  .meta b { font-weight: 600; word-break: break-word; }
  .brief { background: var(--soft); border-radius: 10px; padding: 10px 12px; margin: 10px 0 18px; font-size: 9.5pt; color: #2b3a48; }
  .brief span { font: 600 7pt ui-monospace, Menlo, Consolas, monospace; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); display: block; margin-bottom: 3px; }
  .sec { padding: 14px 0 12px; border-top: 1px solid var(--line); page-break-inside: avoid; break-inside: avoid; }
  h2 { font-size: 12.5pt; margin: 0 0 6px; letter-spacing: -.01em; }
  h3 { font-size: 11pt; margin: 12px 0 4px; }
  p, li { margin: 0 0 6px; }
  .checked { display: inline-block; font: 500 8pt ui-monospace, Menlo, Consolas, monospace; color: var(--green); background: var(--green-soft); padding: 2px 8px; border-radius: 99px; margin-bottom: 8px; }
  table.kv { width: 100%; border-collapse: collapse; }
  table.kv td { padding: 6px 2px; border-bottom: 1px solid var(--line); }
  table.kv tr:last-child td { border-bottom: 0; }
  table.kv td.num { text-align: right; font-weight: 650; font-variant-numeric: tabular-nums; }
  ol.rank { list-style: none; counter-reset: r; padding: 0; margin: 4px 0 0; display: flex; flex-wrap: wrap; gap: 6px; }
  ol.rank li { counter-increment: r; border: 1px solid var(--line); border-radius: 99px; padding: 4px 12px 4px 6px; margin: 0; font-weight: 600; }
  ol.rank li::before { content: counter(r); display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--ink); color: #fff; font-size: 8pt; margin-right: 7px; }
  .big { font-size: 20pt; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
  pre { white-space: pre-wrap; word-break: break-word; font: 8.5pt/1.5 ui-monospace, Menlo, Consolas, monospace; background: var(--soft); border-radius: 8px; padding: 10px 12px; margin: 6px 0 0; }
  .machine h2 { font-size: 9pt; color: var(--muted); font-weight: 600; }
  .machine pre { font-size: 7pt; color: #3d4b58; word-break: break-all; }
  figure.art { margin: 8px 0; padding: 18px; border: 1px solid var(--line); border-radius: 10px; text-align: center; }
  figure.art img { max-width: 100%; max-height: 360px; }
  code { font: 9pt ui-monospace, Menlo, Consolas, monospace; background: var(--soft); padding: 1px 4px; border-radius: 4px; }
  .verify { margin-top: 18px; border: 1px solid var(--line); border-left: 3px solid var(--green); border-radius: 8px; padding: 10px 12px; font-size: 8.5pt; color: var(--muted); page-break-inside: avoid; }
  .verify b { color: var(--ink); }
  .verify .h { font: 8pt ui-monospace, Menlo, Consolas, monospace; color: var(--ink); word-break: break-all; display: block; margin-top: 4px; }
  .foot { display: flex; justify-content: space-between; margin-top: 14px; font: 7.5pt ui-monospace, Menlo, Consolas, monospace; color: var(--muted); }
  @page { size: A4; margin: 14mm 12mm; }
  @media print { .page { padding: 0; max-width: none; } }
</style></head><body><div class="page">
<div class="top"><div class="brand"><span class="mark">b</span>bindr</div><div class="doc">Delivery report</div></div>
<h1>${inlineHtml(title)}</h1>
<p class="lede">Work delivered through a Bindr Room on Tachi, checked before payment.</p>
<div class="meta">
  <div><span>Room</span><b>${meta.roomId ? `#${esc(meta.roomId)}` : "—"}</b></div>
  <div><span>Delivered by</span><b>${esc(by || "—")}</b></div>
  <div><span>Date</span><b>${esc(date)}</b></div>
</div>
${meta.task ? `<div class="brief"><span>What was asked</span>${esc(meta.task)}</div>` : ""}
${toPrintHtml(blocks.filter((b) => !(b.kind === "p" && /^Delivered by /.test(b.lines[0]))))}
<div class="verify"><b>Verify this document.</b> Its keccak256 hash below is recorded on Tachi Signet in Room ${meta.roomId ? `#${esc(meta.roomId)}` : ""}'s deliver transaction. If one character changes, the hash won't match.<span class="h">${hash}</span></div>
<div class="foot"><span>bindr-lac.vercel.app</span><span>Agents can be tricked. Their money can't.</span></div>
</div>
${autoPrint ? "<script>window.onload = () => { window.focus(); window.print(); };</script>" : ""}
</body></html>`;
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
          isKv(b) ? (
            <table key={i} className="reportkv">
              <tbody>
                {b.lines.map((l, j) => {
                  const m = KV.exec(l)!;
                  return (
                    <tr key={j}>
                      <td>
                        <Inline text={m[1]} />
                      </td>
                      <td>{m[2]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : isNote(b) ? (
            <p key={i} className="reportnote">
              <Inline text={b.lines[0].slice(1, -1)} />
            </p>
          ) : b.kind === "code" && b.lang === "json" ? (
            <details key={i} className="reportjson">
              <summary>Show the JSON the evaluator checks</summary>
              <pre className="reportcode mono"><JavaScriptTokens source={b.lines[0]} language="json" /></pre>
            </details>
          ) : b.kind === "code" && b.lang === "svg" ? (
            <Artwork key={i} svg={b.lines[0]} name={fileName(roomId, winner)} />
          ) : b.kind === "code" ? (
            <pre key={i} className="reportcode mono"><code><JavaScriptTokens source={b.lines[0]} language={b.lang ?? ""} /></code></pre>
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
