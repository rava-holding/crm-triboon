import { describe, expect, it } from "vitest";
import { formatDeletionRow } from "./audit-display";

describe("formatDeletionRow", () => {
  it("shows request title on delete", () => {
    const r = formatDeletionRow({
      action: "delete",
      entity: "request",
      entityId: "12",
      before: { title: "نیاز تست", status: "open" },
    });
    expect(r.typeLabel).toBe("نیاز");
    expect(r.detail).toBe("نیاز تست");
  });

  it("shows merge source name", () => {
    const r = formatDeletionRow({
      action: "merge",
      entity: "supplier",
      entityId: "x",
      before: { name: "فروشگاه الف", mergedFrom: "y" },
    });
    expect(r.detail).toBe("فروشگاه الف");
  });
});