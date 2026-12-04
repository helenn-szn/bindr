import { agent } from "@/lib/engine/keys";
import { aiInfo } from "@/lib/engine/llm";
import { directory } from "@/lib/directory";
import { readCard } from "@/lib/external";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const timed = async <T,>(f: () => Promise<T>) => {
  const t = Date.now();
  try {
    return { ok: true, ms: Date.now() - t, value: await Promise.race([f(), new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), 15_000))]) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: String((e as Error).message ?? e).slice(0, 160) };
  }
};

/** Pre-flight for a demo: is every dependency a Room needs answering right now? Reads only. */
export async function GET() {
  const treasury = agent("treasury").tachi;
  const [tachi, sats, ens, ai] = await Promise.all([
    timed(async () => (await treasury.chainTime()).toString()),
    timed(async () => (await treasury.sats()).toString()),
    timed(async () => {
      const d = await directory();
      if (!d) throw new Error("ENS unreachable");
      return { agents: d.agents.length, external: d.agents.filter((a) => a.endpoint).map((a) => ({ name: a.name, endpoint: a.endpoint })) };
    }),
    timed(() => aiInfo()),
  ]);
  const external = ens.ok
    ? await Promise.all(
        (ens.value as { external: { name: string; endpoint: string }[] }).external.map(async (a) => ({
          name: a.name,
          ...(await timed(async () => (await readCard(a.endpoint)).name)),
        })),
      )
    : [];
  const treasurySats = sats.ok ? Number(sats.value) : 0;
  const warnings = [
    !tachi.ok && "Tachi RPC isn't answering",
    sats.ok && treasurySats < 20_000 && `Demo treasury is low on gas (${treasurySats} sats); a Room needs roughly 5,000-10,000`,
    !ens.ok && "ENS (Sepolia) isn't answering",
    ai.ok && /scripted|no AI/.test(String(ai.value)) && "No AI model: agents will use scripted replies",
    ...external.filter((e) => !e.ok).map((e) => `${e.name}'s server isn't answering`),
  ].filter(Boolean);
  return Response.json({ ok: warnings.length === 0, warnings, tachi, treasurySats, ens, ai, external }, { headers: { "cache-control": "no-store" } });
}
