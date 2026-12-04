// Small display helpers. Agents themselves are found live: see lib/directory.ts.
export const label = (ensName: string) => ensName.split(".")[0];
export const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
