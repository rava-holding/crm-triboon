import { describe, expect, it } from "vitest";
import {
  classifyNote, formatContactPhoneDisplay, formatContactPickerLabel, formatPhone, formatPhoneExtension,
  normalizeDomain, normalizeFa, normalizePhone, normalizePhoneExtension, squashKey,
} from "./normalize";

describe("normalizeFa / squashKey", () => {
  it("unifies Arabic letters, digits and spacing", () => {
    expect(normalizeFa("  علي   كاظمي ")).toBe("علی کاظمی");
    expect(normalizeFa("۱۲٣")).toBe("123");
    expect(squashKey("اسپرسو ساز")).toBe(squashKey("اسپرسوساز"));
    expect(squashKey("لپ‌تاپ")).toBe(squashKey("لپ تاپ"));
  });
});

describe("normalizeDomain", () => {
  it("extracts hosts and rejects names", () => {
    expect(normalizeDomain("https://www.Rio.coffee/")).toBe("rio.coffee");
    expect(normalizeDomain("http://sedastore.com/shop?x=1")).toBe("sedastore.com");
    expect(normalizeDomain(" diakosoren.com")).toBe("diakosoren.com");
    expect(normalizeDomain("روغن لادن")).toBeNull();
    expect(normalizeDomain("وال‌مارکت")).toBeNull();
    expect(normalizeDomain("-")).toBeNull();
    expect(normalizeDomain(null)).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("restores the leading zero of excel floats", () => {
    expect(normalizePhone(9127536927.0).phone).toBe("09127536927");
    expect(normalizePhone(2126327441.0).phone).toBe("02126327441");
    expect(normalizePhone(5138440000).phone).toBe("05138440000");
    expect(normalizePhone("09127536927").phone).toBe("09127536927");
    expect(normalizePhone("۰۹۱۲۷۵۳۶۹۲۷").phone).toBe("09127536927");
    expect(normalizePhone("+98 912 753 6927").phone).toBe("09127536927");
  });
  it("keeps invalid numbers raw for review", () => {
    expect(normalizePhone(2012345)).toEqual({ phone: null, raw: "2012345", channel: "tel" });
    expect(normalizePhone(91275369)).toMatchObject({ phone: null, raw: "91275369" });
  });
  it("detects channels", () => {
    expect(normalizePhone("واتس آپ")).toEqual({ phone: null, raw: "واتس آپ", channel: "whatsapp" });
    expect(normalizePhone("گوگل میت").channel).toBe("meet");
    expect(normalizePhone("-")).toEqual({ phone: null, raw: null, channel: "tel" });
    expect(normalizePhone(null).phone).toBeNull();
  });
  it("formats for display", () => {
    expect(formatPhone("09127536927")).toBe("\u2066۰۹۱۲ ۷۵۳ ۶۹۲۷\u2069");
    expect(formatPhone("02126327441")).toBe("\u2066۰۲۱ ۲۶۳۲۷۴۴۱\u2069");
  });
  it("normalizes phone extension", () => {
    expect(normalizePhoneExtension("")).toEqual({ extension: null });
    expect(normalizePhoneExtension("۱۰۰")).toEqual({ extension: "100" });
    expect(normalizePhoneExtension("abcdef").invalid).toBe(true);
    expect(normalizePhoneExtension("1234567").invalid).toBe(true);
  });
  it("formats extension and contact phone line", () => {
    expect(formatPhoneExtension("100")).toBe("داخلی ۱۰۰");
    expect(formatContactPhoneDisplay({ phone: "02126327441", phoneExtension: "100" })).toContain("داخلی ۱۰۰");
  });
  it("builds picker label", () => {
    const label = formatContactPickerLabel({
      name: "دفتر مرکزی", attnName: "خانم کریمی", role: "مدیر مالی", phone: "02126327441", phoneExtension: "100",
    });
    expect(label).toContain("دفتر مرکزی");
    expect(label).toContain("خانم کریمی");
    expect(label).toContain("—");
  });
});

describe("classifyNote on real notes", () => {
  const cases: [string, string][] = [
    ["پاسخگو نبودند.", "no_answer"],
    ["پاسخگو نبودند. (رد تماس)", "no_answer"],
    ["قطع کرد.", "no_answer"],
    ["خاموش است.", "unreachable"],
    ["در دسترس نیست.", "unreachable"],
    ["", "unknown"],
    ["-", "unknown"],
    ["تمایلی به همکاری نداشتند.", "refused"],
    ["تمایلی به تهاتر نداشت", "refused"],
    ["گفت امروز اوکی نبود با تهاتر ChatGPT بیزنس", "refused"],
    ["گفت قبلا هم صحبت کردیم. ما تهاتر نمیکنیم.", "refused"],
    ["گفت الان چون رپورتاژهاش رو گرفته نیازی نداره", "no_need"],
    ["اوکی بود که تهاتر کنیم قرار شد براش کمپین ببندم.", "interested"],
    ["براش لیست رو هم فرستادم", "sent_offer"],
    ["گفت یه چک کنم با سئوکارمون خبر میدم", "talked"],
  ];
  for (const [note, expected] of cases) it(`${note || "(empty)"} → ${expected}`, () => expect(classifyNote(note)).toBe(expected));
});
