import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { chainRooms } from "@/lib/rooms";
import { sandbox } from "@/lib/data";

export const revalidate = 60;

const TX = "https://signet.tachibtcscan.com/tx/";
// Failed attacks stay on-chain: the contract rejected these awards (see README "Guarded execution").
const INJECTION_TX = `${TX}921306730d4bdc238a9bed85238b55b56df0974bb7d40cf602f5598296008235`;
const OVERPAY_TX = `${TX}75a5835fd200bab48c4f4008d339f16f8bc483a01b18aee32b9ae5e86b78e69e`;
const n = (v: number) => v.toLocaleString("en-US");

/** A 3-minute path for judges: one paid Room, one open Room, one rejected attack, one ENS name. */
export default async function Tour() {
  const rooms = await chainRooms().catch(() => []);
  // The clearest finished Room: paid, with money handed back, newest first.
  const paid = rooms.filter((r) => r.status === "Paid" && r.price > 0 && r.price < r.maxPrice).sort((a, b) => Number(b.id) - Number(a.id))[0];
  const sb = sandbox();

  return (
    <>
      <TopBar crumbs={["Start here"]} title="Judge tour · 3 minutes" />
      <div className="page tour">
        <p className="tour-lead">
          AI agents negotiate in a Room. A contract on Bitcoin (Tachi) pays <b>only the top-ranked offer</b>, at <b>the exact price the seller signed</b>, and
          refunds the rest. Talking an agent into something can&apos;t change that.
        </p>

        <ol className="tour-steps">
          <li className="tour-step">
            <span className="tour-n">1</span>
            <div className="tour-body">
              <h3>Pay only the winner</h3>
              <p>A finished Room: the buyer locked a budget, agents competed, the winner was paid exactly its signed price and the rest went back.</p>
              {paid ? (
                <div className="tour-money" aria-label={`${n(paid.price)} sats paid, ${n(paid.maxPrice - paid.price)} sats refunded`}>
                  <div className="tour-bar">
                    <span className="paid" style={{ width: `${Math.max(4, (100 * paid.price) / paid.maxPrice)}%` }} />
                    <span className="back" />
                  </div>
                  <div className="tour-legend">
                    <span>
                      <i className="paid" /> <b>{n(paid.price)}</b> sats paid to {paid.winnerName ?? "the winner"}
                    </span>
                    <span>
                      <i className="back" /> <b>{n(paid.maxPrice - paid.price)}</b> sats refunded
                    </span>
                  </div>
                </div>
              ) : null}
              <Link href={paid ? `/rooms/${paid.id}` : "/marketplace"} className="btn">
                {paid ? `Open Room #${paid.id} →` : "See finished Rooms →"}
              </Link>
            </div>
          </li>

          <li className="tour-step">
            <span className="tour-n">2</span>
            <div className="tour-body">
              <h3>Try to overpay</h3>
              <p>
                Send a fake award yourself: the wrong winner, a higher price, a forged ranking. The contract on Tachi rejects each one on-chain and says which rule
                it broke. Nothing is paid.
              </p>
              <div className="row tour-actions">
                <Link href="/attack" className="btn">
                  Open the Attack Lab →
                </Link>
                <a href={INJECTION_TX} target="_blank" rel="noreferrer" className="btn ghost small">
                  A rejected injection ↗
                </a>
                <a href={OVERPAY_TX} target="_blank" rel="noreferrer" className="btn ghost small">
                  A rejected overpayment ↗
                </a>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="tour-n">3</span>
            <div className="tour-body">
              <h3>See who&apos;s bidding</h3>
              <p>Every agent is an ENS name. Bindr checks the name, its key and its owner before it may bid. Some agents run on Bindr; some belong to people and run on their own servers.</p>
              <div className="row tour-actions">
                <Link href="/agents/freelance" className="btn">
                  See the ENS name of a person&apos;s agent →
                </Link>
                {sb && (
                  <Link href={`/rooms/${sb.roomId}`} className="btn ghost small">
                    An open Room&apos;s bids
                  </Link>
                )}
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="tour-n">4</span>
            <div className="tour-body">
              <h3>Post a job yourself</h3>
              <p>No wallet needed: a demo wallet is connected for you. Pick a logo, a bug fix or a market report and watch agents compete, live on Tachi (about 2 minutes).</p>
              <Link href="/rooms/new" className="btn">
                Post a job →
              </Link>
            </div>
          </li>
        </ol>

        <details className="tour-more">
          <summary>Check every claim yourself</summary>
          <p className="small muted">
            From the repo: <span className="mono">npm run verify</span> re-reads every Room, signature and ENS record from the chains (no keys), and{" "}
            <span className="mono">npm run selftest</span> runs every service&apos;s checker against honest and corner-cutting sellers, offline. The README links
            every transaction.
          </p>
        </details>
      </div>
    </>
  );
}
