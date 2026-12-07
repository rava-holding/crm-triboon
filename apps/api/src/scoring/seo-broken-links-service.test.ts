import { describe, expect, it, vi, beforeEach } from "vitest";
import { resetBrokenLinkCheckServiceState, refreshBrokenLinkCheckForDomain } from "./seo-broken-links-service";
import { resetBrokenLinkStandaloneGuards } from "./seo-broken-links-probe";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => (key === "seo.brokenLinkCheck" ? true : null)),
}));

const store = new Map<string, unknown>();

function mockDb() {
  const rows = () => [...store.entries()].map(([domain, payload]) => ({ domain, payload }));
  const whereChain = () => {
    const all = rows();
    return {
      limit: async (n: number) => all.slice(0, n),
      then: (onF: (v: typeof all) => unknown) => Promise.resolve(all).then(onF),
    };
  };
  return {
    select: () => ({
      from: () => ({
        where: () => whereChain(),
      }),
    }),
    insert: () => ({
      values: (v: { domain: string; payload: unknown }) => ({
        onConflictDoUpdate: async () => { store.set(v.domain, v.payload); },
      }),
    }),
  } as never;
}

describe("refreshBrokenLinkCheckForDomain", () => {
  beforeEach(async () => {
    store.clear();
    resetBrokenLinkCheckServiceState();
    resetBrokenLinkStandaloneGuards();
    vi.restoreAllMocks();
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => (key === "seo.brokenLinkCheck" ? true : null));
  });

  it("returns disabled note when flag off", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockResolvedValue(false);
    const field = await refreshBrokenLinkCheckForDomain({ db: mockDb() } as never, "shop.ir");
    expect(field.value).toBeNull();
    expect(field.note).toContain("خاموش");
  });

  it("persists healthy probes", async () => {
    const html = `<html><body><a href="/product/a">a</a><a href="/contact">c</a></body></html>`;
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({
      url: "https://shop.ir/",
      html,
      status: 200,
      fetchMs: 1,
    });
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      if (String(url).includes("robots")) {
        return { url, status: 200, text: "User-agent: *\nAllow: /\n", contentType: "text/plain", location: null } as never;
      }
      return { url, status: 200, text: "ok", contentType: "text/html", location: null } as never;
    });
    const field = await refreshBrokenLinkCheckForDomain({ db: mockDb() } as never, "shop.ir");
    expect(field.note).not.toContain("خاموش");
    expect((field.value?.checkedCount ?? 0)).toBeGreaterThan(0);
    expect(store.has("shop.ir")).toBe(true);
  });
});