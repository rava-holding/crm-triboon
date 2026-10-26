import { describe, expect, it } from "vitest";
import { daysUntil, summarizeAccount, usedOf, type EntryDto, type FacilityDto } from "./accounts";

const fac = (o: Partial<FacilityDto> & Pick<FacilityDto, "direction" | "amount" | "used">) => ({ status: "active" as const, expiresInDays: null, ...o });
const ent = (o: Partial<EntryDto>) => ({ type: "usage" as const, amount: 0, increases: true, voided: false, ack: "none" as const, facilityId: "f1", ...o });

describe("account maths", () => {
  it("counts used from usage and adjustments but never from voided entries", () => {
    const e = [ent({ amount: 300 }), ent({ type: "adjust", amount: 50, increases: true }), ent({ type: "adjust", amount: 20, increases: false }), ent({ amount: 999, voided: true }), ent({ amount: 5, facilityId: "other" })];
    expect(usedOf(e, "f1")).toBe(330);
  });

  it("verbal 500 with 300 used leaves 200 open", () => {
    const s = summarizeAccount([fac({ direction: "received", amount: 500, used: 300 })], []);
    expect(s.received).toMatchObject({ committed: 500, used: 300, remaining: 200, open: 200, overdrawn: 0 });
    expect(s.net).toBe(300); // ما ۳۰۰ استفاده کرده‌ایم و چیزی به آن‌ها نداده‌ایم
  });

  it("nets both directions and cash payments", () => {
    const facilities = [fac({ direction: "received", amount: 1000, used: 700 }), fac({ direction: "given", amount: 400, used: 250 })];
    const entries = [ent({ type: "payment_out", amount: 100, facilityId: null }), ent({ type: "payment_in", amount: 30, facilityId: null }), ent({ type: "payment_out", amount: 9999, voided: true, facilityId: null })];
    const s = summarizeAccount(facilities, entries);
    expect(s.net).toBe(700 - 250 - 100 + 30);
    expect(s.paymentsOut).toBe(100);
    expect(s.paymentsIn).toBe(30);
    expect(s.given.remaining).toBe(150);
  });

  it("flags overdrawn facilities, ignores cancelled and excludes closed from the open amount", () => {
    const s = summarizeAccount([
      fac({ direction: "received", amount: 100, used: 130 }),
      fac({ direction: "received", amount: 500, used: 0, status: "cancelled" }),
      fac({ direction: "given", amount: 200, used: 50, status: "closed" }),
    ], []);
    expect(s.received).toMatchObject({ committed: 100, used: 130, overdrawn: 30, open: 0 });
    expect(s.given).toMatchObject({ committed: 200, open: 0 });
    expect(s.activeFacilities).toBe(1);
  });

  it("counts disputes and facilities expiring within 30 days", () => {
    const s = summarizeAccount([fac({ direction: "given", amount: 100, used: 10, expiresInDays: 12 }), fac({ direction: "given", amount: 100, used: 100, expiresInDays: 5 }), fac({ direction: "given", amount: 100, used: 0, expiresInDays: -3 })],
      [ent({ ack: "disputed" }), ent({ ack: "disputed", voided: true }), ent({ ack: "confirmed" })]);
    expect(s.expiringSoon).toBe(1);
    expect(s.openDisputes).toBe(1);
  });

  it("computes days until a date", () => {
    expect(daysUntil("2026-11-05", "2026-10-26")).toBe(10);
    expect(daysUntil("2026-10-20", "2026-10-26")).toBe(-6);
    expect(daysUntil(null, "2026-10-26")).toBeNull();
  });
});
