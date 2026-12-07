import { OPS_PROVIDER_MAX_PER_MINUTE } from "@triboon/shared";

const WINDOW_MS = 60_000;

let cooldownUntil = 0;
const timestamps: number[] = [];

export function resetOpenPageScoreRateLimit() {
  cooldownUntil = 0;
  timestamps.length = 0;
}

export function recordOpenPageScore429(retryAfterSec = 60) {
  cooldownUntil = Math.max(cooldownUntil, Date.now() + retryAfterSec * 1000);
}

export function recordOpenPageScoreRequest(at = Date.now()) {
  timestamps.push(at);
  const cut = at - WINDOW_MS;
  while (timestamps.length && timestamps[0]! < cut) timestamps.shift();
}

export function openPageScoreRateLimitCheck(at = Date.now()): { allowed: true } | { allowed: false; retryAfterSec: number } {
  if (at < cooldownUntil) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((cooldownUntil - at) / 1000)) };
  }
  const cut = at - WINDOW_MS;
  while (timestamps.length && timestamps[0]! < cut) timestamps.shift();
  if (timestamps.length >= OPS_PROVIDER_MAX_PER_MINUTE) {
    const retryAfterSec = Math.max(1, Math.ceil((timestamps[0]! + WINDOW_MS - at) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}