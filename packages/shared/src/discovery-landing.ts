/** اگر از آخرین کشف کاربر بیشتر از این مدت گذشته باشد، صفحهٔ کشف خالی می‌ماند تا نیاز را از منو انتخاب کند. */
export const DISCOVERY_LANDING_FRESH_MS = 2 * 24 * 60 * 60 * 1000;

export function isDiscoveryLandingFresh(lastAtIso: string | null, nowMs = Date.now()): boolean {
  if (!lastAtIso) return false;
  const t = Date.parse(lastAtIso);
  if (Number.isNaN(t)) return false;
  return nowMs - t <= DISCOVERY_LANDING_FRESH_MS;
}

export interface DiscoveryLandingDto {
  /** حداقل یک بار کشف (هر وضعیتی) توسط همین کاربر شروع شده */
  hasAny: boolean;
  lastRequestId: number | null;
  lastAt: string | null;
  /** نیازی که باید خودکار باز شود؛ null یعنی فقط منوی انتخاب */
  autoRequestId: number | null;
}