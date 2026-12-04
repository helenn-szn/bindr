export const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(v, { status, headers: { "Access-Control-Allow-Origin": "*", ...headers } });
export const fail = (e: unknown, status = 500) => json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, status);
export async function body<T>(req: Request): Promise<T> {
  return (await req.json().catch(() => ({}))) as T;
}
