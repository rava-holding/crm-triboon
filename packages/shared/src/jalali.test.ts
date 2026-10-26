import { describe, expect, it } from "vitest";
import {
  isoToJalali, jalaliMonthLength, jalaliToIso, nextPeriod, parseJalali, periodOfInstant,
  periodOfIso, periodRange, tehranDayBounds, toJalali,
} from "./jalali";

describe("jalali", () => {
  it("converts known dates both ways", () => {
    expect(jalaliToIso({ jy: 1405, jm: 1, jd: 1 })).toBe("2026-03-21");
    expect(isoToJalali("2026-03-21")).toEqual({ jy: 1405, jm: 1, jd: 1 });
    // آخرین ردیف لاگ تماس: ۲۸ مهر ۱۴۰۵
    expect(isoToJalali("2026-10-20")).toEqual({ jy: 1405, jm: 7, jd: 28 });
    expect(jalaliToIso({ jy: 1405, jm: 5, jd: 9 })).toBe("2026-07-31");
  });

  it("parses both spreadsheet formats", () => {
    expect(parseJalali("1405/05/09")).toEqual({ jy: 1405, jm: 5, jd: 9 });
    expect(parseJalali("1405/3/19")).toEqual({ jy: 1405, jm: 3, jd: 19 });
    expect(parseJalali("۱۴۰۵/۰۲/۳۰")).toEqual({ jy: 1405, jm: 2, jd: 30 });
    expect(parseJalali("1/31/1405", "mdy")).toEqual({ jy: 1405, jm: 1, jd: 31 });
    expect(parseJalali("1405/07/31")).toBeNull(); // مهر ۳۰ روزه است
    expect(parseJalali("garbage")).toBeNull();
  });

  it("knows esfand length", () => {
    expect(jalaliMonthLength(1403, 12)).toBe(30); // ۱۴۰۳ کبیسه
    expect(jalaliMonthLength(1404, 12)).toBe(29);
    expect(jalaliMonthLength(1405, 6)).toBe(31);
    expect(jalaliMonthLength(1405, 7)).toBe(30);
  });

  it("assigns instants to Tehran days and periods", () => {
    // ۲۳:۵۰ UTC روز ۲۲ مرداد = بامداد ۲۳ مرداد تهران
    const late = new Date("2026-08-13T21:00:00Z");
    expect(toJalali(late)).toEqual({ jy: 1405, jm: 5, jd: 23 });
    expect(periodOfInstant(new Date("2026-08-22T21:00:00Z"))).toBe("1405-06"); // ۱ شهریور تهران
    expect(periodOfIso("2026-07-31")).toBe("1405-05");
  });

  it("builds period ranges and rolls over the year", () => {
    expect(periodRange("1405-05")).toEqual({ start: "2026-07-23", endExclusive: "2026-08-23" });
    expect(nextPeriod("1405-12")).toBe("1406-01");
  });

  it("computes the Tehran day window", () => {
    const { start, end } = tehranDayBounds(new Date("2026-10-20T08:00:00Z"));
    expect(start.toISOString()).toBe("2026-10-19T20:30:00.000Z");
    expect(end.toISOString()).toBe("2026-10-20T20:30:00.000Z");
  });
});

import { addDaysIso, reportWindow, saturdayIndex, tehranStartOf } from "./jalali";
describe("report windows", () => {
  it("weeks start on Saturday and months follow the Jalali calendar", () => {
    expect(saturdayIndex("2026-10-24")).toBe(0); // شنبه
    expect(saturdayIndex("2026-10-30")).toBe(6); // جمعه
    expect(reportWindow("week", "2026-10-28")).toEqual({ from: "2026-10-24", to: "2026-10-31" });
    expect(reportWindow("day", "2026-10-28")).toEqual({ from: "2026-10-28", to: "2026-10-29" });
    // آبان ۱۴۰۵: ۱ آبان = ۲۳ اکتبر ۲۰۲۶
    expect(reportWindow("month", "2026-10-28")).toEqual({ from: "2026-10-23", to: "2026-11-22" });
    expect(reportWindow("custom", "2026-10-28", { from: "2026-10-01", to: "2026-10-10" })).toEqual({ from: "2026-10-01", to: "2026-10-11" });
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("Tehran midnight is 03:30 UTC of the previous day", () => {
    expect(tehranStartOf("2026-10-28").toISOString()).toBe("2026-10-27T20:30:00.000Z");
  });
});
