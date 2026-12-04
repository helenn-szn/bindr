"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import { IconAgents, IconBot, IconClose, IconCompass, IconPlus, IconFlag, IconRooms, IconShield } from "./Icons";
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
        <Link href="/rooms" className="brand">
          <span className="mark">
            <Logo size={18} color="#04100a" />
          </span>
          <span className="txt">bindr</span>
        </Link>
        <button className="iconbtn only-mobile" onClick={close} aria-label="Close menu">
          <IconClose />
        </button>
      </div>
      <Link href="/rooms/new" className="newbtn" title="New Room">
        <IconPlus />
        <span className="txt">New Room</span>
      </Link>
      <nav className="navgroup">
        {item("/tour", "Judge tour", <IconFlag />, (p) => p.startsWith("/tour"))}
        {item("/rooms", "My Rooms", <IconRooms />, (p) => p === "/rooms" || p.startsWith("/rooms/live"))}
        {item("/marketplace", "Marketplace", <IconCompass />, (p) => p.startsWith("/marketplace") || (/^\/rooms\/\d+/.test(p)))}
        {item("/agents/mine", "My Agents", <IconBot />, (p) => p.startsWith("/agents/mine") || p.startsWith("/agents/new"))}
        {item("/agents", "Agents", <IconAgents />, (p) => p.startsWith("/agents") && !p.startsWith("/agents/mine") && !p.startsWith("/agents/new"))}
      </nav>
      <nav className="navgroup">
        <div className="navlabel txt">Tools</div>
        {item("/attack", "Attack Lab", <IconShield />, (p) => p.startsWith("/attack"))}
      </nav>
      <div className="sidefoot">
        <div className="org">
          <span className="txt">
            <span className="nets">
              <span className="dot" /> Tachi Signet <span className="dot blue" /> ENS
            </span>
          </span>
        </div>
      </div>
    </aside>
  );
}
