import type { AppDeps } from "../context";

const limitedUntil = new WeakMap<AppDeps, number>();

export function slowOffpage(deps: AppDeps) {
  limitedUntil.set(deps, Date.now() + 60_000);
}

export function offpageCapacity(deps: AppDeps, configured: unknown) {
  const capacity = Math.max(1, Math.min(32, Math.floor(Number(configured) || 8)));
  return (limitedUntil.get(deps) ?? 0) > Date.now() ? Math.max(1, Math.floor(capacity / 2)) : capacity;
}

type Slots = { active: number; waiting: (() => void)[] };
const searchSlots = new WeakMap<AppDeps, Slots>();

/** Share the worker limit across domains, even when initial queries overlap. */
export async function withOffpageSearchSlot<T>(
  deps: AppDeps, configured: unknown, signal: AbortSignal | undefined, run: () => Promise<T>,
): Promise<T> {
  const slots = searchSlots.get(deps) ?? { active: 0, waiting: [] };
  searchSlots.set(deps, slots);
  await new Promise<void>(resolve => {
    const enter = () => { slots.active++; resolve(); };
    if (slots.active < offpageCapacity(deps, configured)) enter();
    else slots.waiting.push(enter);
  });
  try {
    signal?.throwIfAborted();
    return await run();
  } finally {
    slots.active--;
    if (slots.active < offpageCapacity(deps, configured)) slots.waiting.shift()?.();
  }
}
