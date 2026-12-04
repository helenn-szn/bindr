import { Avatar } from "./Avatar";

/** A tiny looping scene shown while agents negotiate: two agents, a price tag passing between them. */
export function NegotiationScene({ provider, price, label = "negotiating", buyer = "procurement" }: { provider?: string; price?: number; label?: string; buyer?: string }) {
  const b = buyer.replace(/\.bindr\.eth$/, "");
  const p = (provider ?? "provider").replace(/\.bindr\.eth$/, "");
  return (
    <div className="scene" aria-label={`${b} is ${label} with ${p}`}>
      <div className="actor a-left">
        <Avatar name={b} role="buyer" size="lg" />
        <span className="who">{b}</span>
      </div>
      <div className="wire">
        <span className="track" />
        <span className="tag">{price ? price.toLocaleString("en-US") : "…"}</span>
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="actor a-right">
        <Avatar name={p} size="lg" />
        <span className="who">{p}</span>
      </div>
    </div>
  );
}
