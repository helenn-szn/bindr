"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import { IconAgents, IconClose, IconRooms, IconShield } from "./Icons";
import { useShell } from "./Shell";

export function Sidebar() {
  const path = usePathname();
  const { close } = useShell();
  const item = (href: string, text: string, icon: React.ReactNode, match: (p: string) => boolean) => (
    <Link href={href} className={`nav ${match(path) ? "on" : ""}`} title={text}>
      <span className="ico">{icon}</span>
      <span className="txt">{text}</span>
    </Link>
  );
  return (
    <aside className="side" aria-label="Main navigation">
      <div className="brandrow">
        <Link href="/" className="brand">
          <span className="mark">
            <Logo size={18} color="#04100a" />
          </span>
          <span className="txt">bindr</span>
        </Link>
        <button className="iconbtn only-mobile" onClick={close} aria-label="Close menu">
          <IconClose />
        </button>
      </div>
      <nav className="navgroup">
        <div className="navlabel txt">Workspace</div>
        {item("/", "Rooms", <IconRooms />, (p) => p === "/" || p.startsWith("/rooms"))}
        {item("/agents", "Agents", <IconAgents />, (p) => p.startsWith("/agents"))}
      </nav>
      <nav className="navgroup">
        <div className="navlabel txt">Tools</div>
        {item("/attack", "Award simulator", <IconShield />, (p) => p.startsWith("/attack"))}
      </nav>
      <div className="sidefoot">
        <div className="org">
          <span className="avatar sm">N</span>
          <span className="txt">
            NovaDAO
            <span className="nets">
              <span className="dot" /> Tachi Signet <span className="dot blue" /> ENS
            </span>
          </span>
        </div>
      </div>
    </aside>
  );
}
