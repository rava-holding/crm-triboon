import type { AppDeps } from "../context";

const limitedUntil = new WeakMap<AppDeps, number>();

export function slowOffpage(deps: AppDeps) {
  limitedUntil.set(deps, Date.now() + 60_000);
}

export function offpageCapacity(deps: AppDeps, configured: unknown) {
  const capacity = Math.max(1, Math.min(32, Math.floor(Number(configured) || 8)));
  return (limitedUntil.get(deps) ?? 0) > Date.now() ? Math.max(1, Math.floor(capacity / 2)) : capacity;
}
