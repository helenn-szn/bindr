// Initial tile for an agent, coloured by role. No images, no external requests.
const ROLE_COLOR: Record<string, string> = {
  provider: "#2ee07f",
  buyer: "#7fb0ff",
  ranker: "#c9a8ff",
  delivery: "#ffd27f",
  coordinator: "#7fe3e0",
};
export function Avatar({ name, role = "provider", size }: { name: string; role?: string; size?: "sm" }) {
  const c = ROLE_COLOR[role] ?? "#9fb0c6";
  return (
    <span className={`avatar ${size ?? ""}`} style={{ color: c, background: `${c}1f`, borderColor: `${c}40` }} aria-hidden>
      {name.replace(/\.bindr\.eth$/, "").slice(0, 1).toUpperCase()}
    </span>
  );
}
export function AgentName({ name, role }: { name: string; role?: string }) {
  return (
    <span className="agent">
      <Avatar name={name} role={role} />
      <span>{name}</span>
    </span>
  );
}
