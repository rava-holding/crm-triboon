import { describe, expect, it } from "vitest";
import { formatRequestProgress, requestPrimaryHref } from "./request-progress";
import type { RequestItemDto } from "./types";

const base = (over: Partial<RequestItemDto> = {}): RequestItemDto => ({
  id: 1, code: "R-1", title: "تست", assigneeId: null, assignee: null, assignedAt: null, status: "open",
  organizationId: null, organization: null, purpose: "unknown", product: null, category: null, products: [],
  categoryId: null, quantity: null, estimatedValue: null, createdAt: new Date().toISOString(),
  priority: "medium", kind: null, archivedAt: null, dueDate: null,
  leads: { total: 0, active: 0, won: 0, lost: 0 }, stages: {},
  ...over,
});

describe("request progress", () => {
  it("252-like: 15 pending → پیشنهاد + مسیر کشف", () => {
    const r = base({ id: 252, discovery: { pendingCandidates: 15, discoveryRunning: false, discoveryCompleted: true } });
    expect(formatRequestProgress(r).label).toBe("۱۵ پیشنهاد در انتظار بررسی");
    expect(requestPrimaryHref(r)).toBe("/request/252#discovery");
  });

  it("251-like: 7 pending", () => {
    const r = base({ id: 251, discovery: { pendingCandidates: 7, discoveryRunning: false, discoveryCompleted: true } });
    expect(formatRequestProgress(r).label).toBe("۷ پیشنهاد در انتظار بررسی");
  });

  it("running discovery", () => {
    const r = base({ discovery: { pendingCandidates: 0, discoveryRunning: true, discoveryCompleted: false } });
    expect(formatRequestProgress(r).label).toBe("در حال کشف");
    expect(requestPrimaryHref(r)).toBe("/request/1#discovery");
  });

  it("no discovery yet", () => {
    const r = base({ discovery: { pendingCandidates: 0, discoveryRunning: false, discoveryCompleted: false } });
    expect(formatRequestProgress(r).label).toBe("در انتظار کشف");
    expect(requestPrimaryHref(r)).toBe("/request/1");
  });

  it("combined pending and leads", () => {
    const r = base({
      leads: { total: 3, active: 2, won: 0, lost: 1 },
      discovery: { pendingCandidates: 5, discoveryRunning: false, discoveryCompleted: true },
    });
    expect(formatRequestProgress(r).label).toBe("۵ پیشنهاد · ۲ سرنخ فعال");
  });

  it("done empty discovery", () => {
    const r = base({ discovery: { pendingCandidates: 0, discoveryRunning: false, discoveryCompleted: true } });
    expect(formatRequestProgress(r).label).toBe("بدون نتیجه کشف");
  });
});