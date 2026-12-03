"use client";
// Rooms created in this browser. Storage can be unavailable (private mode), so every access is guarded.
export type MyRoom = { jobId: string; roomId?: string; task: string; createdAt: string };
const LIST = "bindr.myRooms";
const JOB = (id: string) => `bindr.job.${id}`;

const get = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

export const myRooms = () => get<MyRoom[]>(LIST, []);
export function saveMyRoom(r: MyRoom) {
  const list = myRooms().filter((x) => x.jobId !== r.jobId);
  set(LIST, [r, ...list].slice(0, 50));
}
export const loadJob = <T,>(id: string) => get<{ job: T; mac: string } | null>(JOB(id), null);
export const saveJob = (id: string, v: { job: unknown; mac: string }) => set(JOB(id), v);
