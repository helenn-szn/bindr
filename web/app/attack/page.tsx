import { sandbox } from "@/lib/data";
import { AttackBox } from "@/components/AttackBox";
import { TopBar } from "@/components/TopBar";

export default function AttackPage() {
  const sb = sandbox();
  return (
    <>
      <TopBar crumbs={["Tools"]} title={sb ? `Award console · Room #${sb.roomId}` : "Award console"} />
      <div className="page">
        <p className="muted" style={{ margin: "0 0 16px" }}>
          Awards are sent to the live Room contract on Tachi. Only valid ones would pay, and the console never sends those, so the Room stays open.
          {sb ? (
            <>
              {" "}
              Room #{sb.roomId} ·{" "}
              <a href={sb.openTx} target="_blank" rel="noreferrer">
                opened on Tachi ↗
              </a>
            </>
          ) : null}
        </p>
        {sb ? (
          <AttackBox
            offers={Object.entries(sb.offers).map(([name, o]) => ({ name, price: Number(o.price), hours: o.deliverySeconds / 3600 }))}
            top={sb.scores[0]?.provider}
            buyer={sb.buyer}
            explorer="https://signet.tachibtcscan.com"
          />
        ) : (
          <div className="card muted">
            No simulation Room yet. Run <span className="mono">npm run room:sandbox</span>.
          </div>
        )}
      </div>
    </>
  );
}
