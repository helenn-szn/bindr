import { AsyncLocalStorage } from "node:async_hooks";

export const liveExecution = new AsyncLocalStorage<boolean>();
export const strictLive = () => liveExecution.getStore() === true;

export function requireLive(condition: unknown, reason: string) {
  if (strictLive() && !condition) throw new Error(`Strict live mode: ${reason}`);
}

export const hasText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
