import type { Step } from "@/lib/data";

export function TrialIssues({ steps }: { steps: Step[] }) {
  const failures = steps.filter((step) => !step.ok && step.step.startsWith("x402 trial with "));
  if (!failures.length) return null;

  return (
    <section className="card" aria-label="x402 trial issues">
      <h3 className="cardtitle">x402 trial issues</h3>
      <ul>
        {failures.map((failure, i) => (
          <li key={i} className="small">
            {failure.step.slice("x402 trial with ".length)}
            {failure.step.includes("trial endpoint:") && !failure.step.includes("no trial payment was recorded") && (
              <span className="muted"> · Bindr did not record a trial payment.</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
