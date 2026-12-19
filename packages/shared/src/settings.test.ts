import { describe, expect, it } from "vitest";
import { can, homePath } from "./roles";
import { settingByKey, SETTINGS, validateSettingValue } from "./settings";
import { fmtInput, fmtInputLatin, parseToman } from "./format";

describe("settings registry", () => {
  it("has unique keys", () => {
    expect(new Set(SETTINGS.map((s) => s.key)).size).toBe(SETTINGS.length);
  });

  it("validates values by type", () => {
    const target = settingByKey("calls.dailyTarget")!;
    expect(validateSettingValue(target, 25)).toEqual({ ok: true, value: 25 });
    expect(validateSettingValue(target, -1).ok).toBe(false);
    expect(validateSettingValue(target, "25").ok).toBe(false);

    const relay = settingByKey("ai.relayUrl")!;
    expect(validateSettingValue(relay, "https://relay.example.com")).toEqual({ ok: true, value: "https://relay.example.com" });
    expect(validateSettingValue(relay, "")).toEqual({ ok: true, value: "" });
    expect(validateSettingValue(relay, "ftp://x").ok).toBe(false);

    const key = settingByKey("ai.openrouterApiKey")!;
    expect(validateSettingValue(key, null)).toEqual({ ok: true, value: null });
    expect(validateSettingValue(key, "  ").ok).toBe(false);

    const rounding = settingByKey("money.settlementRounding")!;
    expect(validateSettingValue(rounding, "floor").ok).toBe(true);
    expect(validateSettingValue(rounding, "banker").ok).toBe(false);
  });
});

describe("rbac", () => {
  it("never shows supplier contacts to group companies", () => {
    expect(can("org_member", "suppliers.contacts.view")).toBe(false);
    expect(can("specialist", "suppliers.contacts.view")).toBe(true);
  });
  it("restricts settings management to admin", () => {
    expect(can("admin", "settings.manage")).toBe(true);
    expect(can("manager", "settings.manage")).toBe(false);
    expect(can("manager", "settings.view")).toBe(true);
  });
  it("opens the personal dashboard and blocks financial permissions", () => {
    expect(can("specialist", "dashboard.view")).toBe(true);
    for (const perm of ["accounts.view", "accounts.manage", "reports.view", "commissions.view"] as const) {
      expect(can("specialist", perm)).toBe(false);
    }
    expect(can("manager", "dashboard.view")).toBe(true);
    expect(homePath("specialist")).toBe("/");
    expect(homePath("manager")).toBe("/");
  });
});

describe("money input", () => {
  it("round-trips toman input with Persian digits", () => {
    expect(fmtInput("12500000")).toBe("۱۲٬۵۰۰٬۰۰۰");
    expect(parseToman("۱۲٬۵۰۰٬۰۰۰")).toBe(12_500_000);
    expect(parseToman("")).toBe(0);
  });
  it("formats latin money input with dots and normalizes Persian digits", () => {
    expect(fmtInputLatin("12500000")).toBe("12.500.000");
    expect(fmtInputLatin("۲٬۰۰۰٬۰۰۰")).toBe("2.000.000");
    expect(parseToman("2.000.000")).toBe(2_000_000);
  });
});
