"use client";
import { useEffect, useRef, useState } from "react";

export type FlowOption = { id: string; group: string; label: string; hint: string; short: string; icon: string };

/** Line icons (24×24, stroke) for each kind of work. */
const ICONS: Record<string, string> = {
  research: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6M11 8v6",
  data: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12",
  debug: "M8 9h8v6a4 4 0 0 1-8 0zM9 9V7a3 3 0 0 1 6 0v2M4 12h4M16 12h4M5 7l3 2M19 7l-3 2M5 18l3-2M19 18l-3-2",
  api: "M4 7h10M10 4l4 3-4 3M20 17H10M14 14l-4 3 4 3",
  logo: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 3v18M4 7.5l8 4.5 8-4.5",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5a1.5 1.5 0 1 0 0-.01",
  edu: "M2 9l10-5 10 5-10 5zM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5M22 9v6",
  lesson: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h6M8 11h6",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 11l2 2 4-4",
  brand: "M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.5-1.5 0-1.2-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4-4-7.5-9-7.5zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01",
};
export function FlowIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name] ?? ICONS.research} />
    </svg>
  );
}

/** A dark, grouped picker for what the Room buys: icon, name and one line each, keyboard friendly. */
export function FlowPicker({ options, value, onChange }: { options: FlowOption[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => o.id === value)));
  const root = useRef<HTMLDivElement>(null);
  const cur = options.find((o) => o.id === value) ?? options[0];
  const groups = [...new Set(options.map((o) => o.group))];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (i: number) => {
    onChange(options[i].id);
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) pick(active);
      else setOpen(true);
    }
  };

  return (
    <div className={`flowpicker ${open ? "open" : ""}`} ref={root} onKeyDown={onKey}>
      <button type="button" id="flow" className="fp-current" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="fp-icon">
          <FlowIcon name={cur.icon} />
        </span>
        <span className="fp-text">
          <span className="fp-group">{cur.group}</span>
          <span className="fp-label">{cur.label}</span>
        </span>
        <svg className="fp-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="fp-menu" role="listbox" aria-label="What are you buying?">
          {groups.map((g) => (
            <div key={g} className="fp-sec">
              <div className="fp-head">{g}</div>
              <div className="fp-items">
                {options.map((o, i) =>
                  o.group !== g ? null : (
                    <button
                      type="button"
                      role="option"
                      key={o.id}
                      data-i={i}
                      aria-selected={o.id === value}
                      className={`fp-item ${o.id === value ? "sel" : ""} ${i === active ? "act" : ""}`}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(i)}
                    >
                      <span className="fp-icon sm">
                        <FlowIcon name={o.icon} size={18} />
                      </span>
                      <span className="fp-text">
                        <span className="fp-label">{o.label}</span>
                        <span className="fp-short">{o.short}</span>
                      </span>
                      {o.id === value && (
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="fp-tick" aria-hidden>
                          <path d="M5 12l5 5 9-10" />
                        </svg>
                      )}
                    </button>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
