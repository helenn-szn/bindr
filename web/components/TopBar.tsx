import { MenuButton } from "./MenuButton";
import { WalletButton } from "./WalletButton";

export function TopBar({ crumbs, title, children }: { crumbs?: string[]; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="bar">
      <div className="barleft">
        <MenuButton />
        <div style={{ minWidth: 0 }}>
          {crumbs?.length ? <div className="crumbs">{crumbs.join(" / ")}</div> : null}
          <div className="title">{title}</div>
        </div>
      </div>
      <div className="row">
        {children}
        <WalletButton />
      </div>
    </header>
  );
}
