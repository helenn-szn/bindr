import Link from "next/link";
import { addr, EXPLORER } from "@/lib/chain";
import { roomEvidence } from "@/lib/roomEvidence";
import type { ChainRoom } from "@/lib/rooms";
import { ProofCard } from "./ProofCard";

export async function PublicRoomEvidence({ room }: { room: ChainRoom }) {
  const evidence = await roomEvidence(room.id, room.refundTo, room.escrowToken);
  const award = evidence?.award;
  const settlement = evidence?.entries.find((entry) => entry.label === "Payout released" || entry.label === "Escrow refunded");
  return (
    <>
      <section className="card stackg" aria-labelledby="room-evidence">
        <h2 className="cardtitle" id="room-evidence">Public on-chain evidence</h2>
        {evidence?.entries.length ? (
          <ul>
            {evidence.entries.map((entry) => (
              <li key={`${entry.url}-${entry.label}`}>
                <a href={entry.url} target="_blank" rel="noreferrer">{entry.label} ↗</a>
                {entry.detail && <span className="muted small"> · {entry.detail}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Individual receipts are currently unavailable in this view. <a href={`${EXPLORER}/address/${addr("Bindr")}`} target="_blank" rel="noreferrer">Inspect the Room contract on Tachi ↗</a></p>
        )}
        {award && (
          <details>
            <summary>Winning offer and signed ranking</summary>
            <dl className="proofraw mono small">
              <dt>Seller</dt><dd>{award.provider}</dd>
              <dt>Payout account</dt><dd>{award.payout}</dd>
              <dt>Signed price</dt><dd>{room.price.toLocaleString("en-US")} BXT</dd>
              <dt>Delivery window</dt><dd>{award.hours}h</dd>
              <dt>Terms hash</dt><dd>{award.termsHash}</dd>
              <dt>Seller signature</dt><dd>{award.signature}</dd>
              <dt>Ranking hash · {award.signerCount} signatures submitted</dt><dd>{award.rankHash}</dd>
              <dt>Score table hash</dt><dd>{award.scoresHash}</dd>
              <dt>Ranked sellers in order</dt>
              <dd><ol>{award.ranked.map((seller, i) => <li key={`${seller}-${i}`}>{seller === award.provider && room.winnerName ? `${room.winnerName} · ${seller}` : seller}</li>)}</ol></dd>
            </dl>
          </details>
        )}
        <p className="muted small">
          Losing offers and private deliverables stay with the buyer. See the <Link href="/attack">Attack Lab</Link> for public examples of rejected awards.
        </p>
      </section>
      {settlement && <ProofCard txUrl={settlement.url} label={room.status === "Refunded" ? "Refund" : "Payout"} />}
    </>
  );
}
