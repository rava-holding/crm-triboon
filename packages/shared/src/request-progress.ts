import { faNum } from "./format";
import type { RequestItemDto } from "./types";

/** آمار کشف در همان کوئری فهرست نیازها (بدون N+1). */
export interface RequestDiscoveryProgress {
  /** کاندیدهای pending در صف کشف (ردشده/تأییدشده شمارش نمی‌شوند) */
  pendingCandidates: number;
  /** job در صف یا در حال اجرا */
  discoveryRunning: boolean;
  /** حداقل یک کشف builtin با وضعیت done */
  discoveryCompleted: boolean;
}

export type RequestProgressTone = "growth" | "gold" | "mist" | "vio" | "sky";

export interface RequestProgressView {
  tone: RequestProgressTone;
  label: string;
}

/** کشف همین نیاز، داخل صفحهٔ مدیریت نیاز (نه صفحهٔ جدا). */
export function requestDiscoveryHref(id: number, extra?: { candidate?: number; prepare?: boolean }): string {
  const q = new URLSearchParams();
  if (extra?.candidate) q.set("candidate", String(extra.candidate));
  if (extra?.prepare) q.set("prepare", "1");
  const s = q.toString();
  return `/request/${id}${s ? `?${s}` : ""}#discovery`;
}

/** مسیر اولویت‌دار برای کلیک روی ردیف نیاز (جزئیات همیشه از دکمهٔ جداگانه). */
export function requestPrimaryHref(r: Pick<RequestItemDto, "id" | "status" | "archivedAt" | "leads" | "discovery">): string {
  if (r.archivedAt || r.status === "done" || r.status === "cancelled") return `/request/${r.id}`;
  const d = r.discovery;
  if (d?.discoveryRunning || (d?.pendingCandidates ?? 0) > 0) return requestDiscoveryHref(r.id);
  if (r.leads.active > 0) return `/pipeline?request=${r.id}`;
  return `/request/${r.id}`;
}

export function formatRequestProgress(r: Pick<RequestItemDto, "leads" | "discovery">): RequestProgressView {
  const d = r.discovery;
  const pending = d?.pendingCandidates ?? 0;
  const running = d?.discoveryRunning ?? false;
  const active = r.leads.active;
  const won = r.leads.won;

  if (won > 0) return { tone: "growth", label: `${faNum(won)} توافق` };
  if (running) return { tone: "vio", label: "در حال کشف" };

  if (pending > 0 && active > 0) {
    return { tone: "gold", label: `${faNum(pending)} پیشنهاد · ${faNum(active)} سرنخ فعال` };
  }
  if (pending > 0) return { tone: "sky", label: `${faNum(pending)} پیشنهاد در انتظار بررسی` };
  if (active > 0) return { tone: "gold", label: `${faNum(active)} سرنخ فعال` };

  if (d?.discoveryCompleted && pending === 0 && active === 0 && r.leads.total === 0) {
    return { tone: "mist", label: "بدون نتیجه کشف" };
  }
  if (r.leads.total > 0 && active === 0) return { tone: "mist", label: "سرنخ‌ها بسته شد" };
  return { tone: "mist", label: "در انتظار کشف" };
}

/** مرتب‌سازی ستون پیشرفت: توافق > کشف > پیشنهاد > سرنخ > انتظار */
export function requestProgressSortKey(r: Pick<RequestItemDto, "leads" | "discovery">): number {
  const d = r.discovery;
  if (r.leads.won > 0) return 5000 + r.leads.won;
  if (d?.discoveryRunning) return 4000;
  const pending = d?.pendingCandidates ?? 0;
  if (pending > 0) return 3000 + pending;
  if (r.leads.active > 0) return 2000 + r.leads.active;
  if (d?.discoveryCompleted) return 500;
  return 0;
}