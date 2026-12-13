import { describe, expect, it, vi } from "vitest";
import { fetchAhrefsDomainRatings } from "./ahrefs-dr-client";

describe("fetchAhrefsDomainRatings", () => {
  it("parses documented bulk DR response", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        domain_rating: {
          license: "https://ahrefs.com",
          targets: [{ target: "shop.ir", domain_rating: 42 }],
        },
      }),
    );
    const r = await fetchAhrefsDomainRatings("k", ["shop.ir"]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ratings.get("shop.ir")).toBe(42);
    vi.unstubAllGlobals();
  });
});