"use client";
import { useShell } from "./Shell";
import { IconMenu, IconPanel } from "./Icons";

/** ☰ on mobile (opens the drawer); panel toggle on desktop (shows/hides the sidebar). */
export function MenuButton() {
  const { toggle, collapsed } = useShell();
  return (
    <button className="iconbtn" onClick={toggle} aria-label={collapsed ? "Show sidebar" : "Toggle sidebar"} title="Toggle sidebar">
      <span className="only-mobile">
        <IconMenu />
      </span>
      <span className="only-desktop">
        <IconPanel />
      </span>
    </button>
  );
}
