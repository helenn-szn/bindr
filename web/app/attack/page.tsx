import { sandbox } from "@/lib/data";
import { AttackBox } from "@/components/AttackBox";
import { TopBar } from "@/components/TopBar";

export default function AttackPage() {
  const sb = sandbox();
  return (
    <>
      <TopBar crumbs={["Tools"]} title="Award simulator" />
      <div className="page">
        <p className="muted" style={{ margin: "0 0 16px" }}>
          Checks an award against the live Room contract (read-only, no transaction).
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
