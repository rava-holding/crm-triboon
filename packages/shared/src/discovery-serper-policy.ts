import { can, type Role } from "./roles";

/** زیر این موجودی Serper، کاربران غیرادمین نمی‌توانند کشف با گوگل شروع کنند. */
export const SERPER_LOW_BALANCE_THRESHOLD = 50;

/** کمتر از این تعداد سایت فقط با settings.manage مجاز است. */
export const DISCOVERY_MIN_RESULTS_ADMIN_ONLY = 15;

export function discoveryMaxResultsForbidden(role: string, maxResults: number): boolean {
  return maxResults < DISCOVERY_MIN_RESULTS_ADMIN_ONLY && !can(role as Role, "settings.manage");
}

export function serperFuelBlocked(opts: {
  googleEnabled: boolean;
  provider: string;
  estimate: number;
  providerBalance: number | null;
  isAdmin: boolean;
}): boolean {
  if (opts.isAdmin) return false;
  if (!opts.googleEnabled || opts.provider === "none" || opts.estimate <= 0) return false;
  if (opts.providerBalance == null) return false;
  return opts.providerBalance < opts.estimate || opts.providerBalance < SERPER_LOW_BALANCE_THRESHOLD;
}