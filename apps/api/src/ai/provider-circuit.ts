import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";

type CircuitKey = string;
const openUntil = new Map<CircuitKey, number>();
const lastReason = new Map<CircuitKey, string>();

const key = (providerId: number, purpose: string) => `${providerId}:${purpose}`;

export function isProviderCircuitOpen(providerId: number, purpose: string): boolean {
  const until = openUntil.get(key(providerId, purpose));
  return until != null && until > Date.now();
}

export function providerCircuitReason(providerId: number, purpose: string): string | null {
  if (!isProviderCircuitOpen(providerId, purpose)) return null;
  return lastReason.get(key(providerId, purpose)) ?? null;
}

/** خطای قطعی ۴۰۳/۴۰۱ سیاست یا کلید — بدون تکرار بی‌جهت همان مسیر */
export async function noteProviderCircuitFailure(
  deps: AppDeps,
  providerId: number,
  purpose: string,
  status: number | undefined,
  message: string,
): Promise<void> {
  if (status !== 401 && status !== 403) return;
  if (status === 403 && /credit|quota|balance|insufficient|اعتبار/i.test(message)) return;
  const baseMs = Number(await readSetting(deps.db, "ai.providerCircuitMs")) || 30 * 60_000;
  const k = key(providerId, purpose);
  openUntil.set(k, Date.now() + baseMs);
  lastReason.set(k, message.slice(0, 200));
}

export const resetProviderCircuitsForTests = () => {
  openUntil.clear();
  lastReason.clear();
};