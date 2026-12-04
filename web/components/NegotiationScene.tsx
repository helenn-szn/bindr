import { Avatar } from "./Avatar";

/** A tiny looping scene shown while agents negotiate: two agents, a price tag passing between them. */
export function NegotiationScene({ provider, price, label = "negotiating" }: { provider?: string; price?: number; label?: string }) {
  const p = (provider ?? "provider").replace(/\.bindr\.eth$/, "");
  return (
    <div className="scene" aria-label={`procurement is ${label} with ${p}`}>
      <div className="actor a-left">
        <Avatar name="procurement" size="lg" />
        <span className="who">procurement</span>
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
