// Each agent is a small robot face with its own colour and features, derived from its name.
// Pure SVG: no images, no external requests.
const COLOR: Record<string, string> = {
  procurement: "#7fb0ff",
  insight: "#2ee07f",
  oracle: "#ffb86b",
  scout: "#5fd4ff",
  nexus: "#b48cff",
  atlas: "#ff8fb1",
  "ranker-1": "#c9a8ff",
  "ranker-2": "#c9a8ff",
  "ranker-3": "#c9a8ff",
  delivery: "#ffd27f",
  coordinator: "#7fe3e0",
};
const PALETTE = ["#2ee07f", "#7fb0ff", "#ffb86b", "#5fd4ff", "#b48cff", "#ff8fb1", "#ffd27f", "#7fe3e0"];

const key = (name: string) => name.replace(/\.bindr\.eth$|\.eth$/, "").toLowerCase();
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function agentColor(name: string) {
  const k = key(name);
  return COLOR[k] ?? PALETTE[hash(k) % PALETTE.length];
}

export function Face({ name, role }: { name: string; role?: string }) {
  const k = key(name);
  const h = hash(k);
  const c = agentColor(name);
  const eyes = role === "ranker" ? 3 : role === "delivery" ? 2 : h % 3; // 0 round · 1 wide · 2 happy · 3 visor
  const antenna = (h >> 3) % 3; // 0 dot · 1 none · 2 twin
  const mouth = (h >> 5) % 3; // 0 smile · 1 flat · 2 open
  const delay = `${(h % 40) / 10}s`;
  return (
    <svg viewBox="0 0 32 32" width="100%" height="100%" aria-hidden>
      {antenna === 0 && (
        <>
          <line x1="16" y1="4" x2="16" y2="8" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="16" cy="3.4" r="1.9" fill={c} />
        </>
      )}
      {antenna === 2 && (
        <>
          <line x1="11" y1="5" x2="12" y2="8" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
          <line x1="21" y1="5" x2="20" y2="8" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="11" cy="4.4" r="1.4" fill={c} />
          <circle cx="21" cy="4.4" r="1.4" fill={c} />
        </>
      )}
      <rect x="4" y="8" width="24" height="20" rx="7" fill={c} fillOpacity=".16" stroke={c} strokeOpacity=".55" strokeWidth="1.4" />
      <rect x="2" y="15" width="2.4" height="6" rx="1.2" fill={c} fillOpacity=".55" />
      <rect x="27.6" y="15" width="2.4" height="6" rx="1.2" fill={c} fillOpacity=".55" />
      <g className="blink" style={{ animationDelay: delay }}>
        {eyes === 0 && (
          <>
            <circle cx="11.5" cy="17" r="2.2" fill={c} />
            <circle cx="20.5" cy="17" r="2.2" fill={c} />
          </>
        )}
        {eyes === 1 && (
          <>
            <rect x="9" y="15.4" width="5" height="3.2" rx="1.6" fill={c} />
            <rect x="18" y="15.4" width="5" height="3.2" rx="1.6" fill={c} />
          </>
        )}
        {eyes === 2 && (
          <>
            <path d="M9.4 18 q2.1 -3 4.2 0" stroke={c} strokeWidth="1.8" fill="none" strokeLinecap="round" />
            <path d="M18.4 18 q2.1 -3 4.2 0" stroke={c} strokeWidth="1.8" fill="none" strokeLinecap="round" />
          </>
        )}
        {eyes === 3 && <rect x="8.5" y="14.8" width="15" height="4.4" rx="2.2" fill={c} />}
      </g>
      {mouth === 0 && <path d="M13 22.6 q3 2.4 6 0" stroke={c} strokeWidth="1.6" fill="none" strokeLinecap="round" />}
      {mouth === 1 && <line x1="13.5" y1="23.2" x2="18.5" y2="23.2" stroke={c} strokeWidth="1.6" strokeLinecap="round" />}
      {mouth === 2 && <rect x="14" y="21.8" width="4" height="2.6" rx="1.3" fill={c} fillOpacity=".8" />}
    </svg>
  );
}

const ROLE_OF: Record<string, string> = {
  procurement: "buyer",
  "ranker-1": "ranker",
  "ranker-2": "ranker",
  "ranker-3": "ranker",
  delivery: "delivery",
  coordinator: "coordinator",
};

export function Avatar({ name, role, size }: { name: string; role?: string; size?: "sm" | "md" | "lg" | "xl" }) {
  const r = role ?? ROLE_OF[key(name)] ?? "provider";
  const c = agentColor(name);
  return (
    <span className={`avatar bot ${size ?? ""}`} style={{ background: `${c}12`, borderColor: `${c}2e` }} aria-hidden>
      <Face name={name} role={r} />
    </span>
  );
}

export function AgentName({ name, role }: { name: string; role?: string }) {
  return (
    <span className="agent">
      <Avatar name={name} role={role} />
      <span>{name}</span>
    </span>
  );
}
