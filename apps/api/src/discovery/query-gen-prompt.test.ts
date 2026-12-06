import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const queriesTs = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "queries.ts"), "utf8");

describe("query_gen prompt semantics", () => {
  it("دستورالعمل‌های حفظ ماهیت نیاز و کانال‌های واقعی در پرامپت هست", () => {
    expect(queriesTs).toMatch(/EXACT product or service/i);
    expect(queriesTs).toMatch(/Do not change the nature of the need/i);
    expect(queriesTs).toMatch(/importer/i);
    expect(queriesTs).toMatch(/brand agency/i);
    expect(queriesTs).toMatch(/goods vs service/i);
    expect(queriesTs).toMatch(/catalog_hint_only/i);
    expect(queriesTs).not.toMatch(/CCTV.*hardcode|دوربین.*hardcode/i);
  });
});