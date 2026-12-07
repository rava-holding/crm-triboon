import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCrmAdapter, offCrmAdapter, resetCrmIntegrationCachesForTests } from "./crm";
import { useFetchTransportForTests } from "../lib/safe-fetch";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(),
  readSecret: vi.fn(),
}));

import { readSecret, readSetting } from "../routes/settings";

useFetchTransportForTests({ trustHost: () => true });

const db = {} as never;
const deps = { db, secretKey: Buffer.alloc(32), secureCookies: false };

describe("CRM adapter", () => {
  beforeEach(() => {
    resetCrmIntegrationCachesForTests();
    vi.mocked(readSetting).mockReset();
    vi.mocked(readSecret).mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetCrmIntegrationCachesForTests();
  });

  it("off by default", async () => {
    vi.mocked(readSetting).mockImplementation(async (_db, key) => (key === "crm.enabled" ? false : null));
    const crm = await getCrmAdapter(deps);
    expect(crm).toBe(offCrmAdapter);
    expect((await crm.ping()).status).toBe("integration_disabled");
  });

  it("enabled without live HTTP stays not_configured", async () => {
    vi.mocked(readSetting).mockImplementation(async (_db, key) => {
      if (key === "crm.enabled") return true;
      if (key === "crm.liveHttpEnabled") return false;
      return null;
    });
    const crm = await getCrmAdapter(deps);
    expect(crm.enabled).toBe(false);
    const purchases = await crm.getTribunePurchases!({ domain: "a.ir", businessName: "a" });
    expect(purchases.integrationStatus).toBe("not_configured");
  });

  it("HTTP 401 and invalid customer JSON", async () => {
    vi.mocked(readSetting).mockImplementation(async (_db, key) => {
      if (key === "crm.enabled") return true;
      if (key === "crm.liveHttpEnabled") return true;
      if (key === "crm.baseUrl") return "https://crm.example.com";
      if (key === "crm.cacheTtlMinutes") return 60;
      return null;
    });
    vi.mocked(readSecret).mockResolvedValue("tok");
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const u = String(input);
      if (u.includes("/health")) return new Response("", { status: 401 });
      if (u.includes("/customers")) return new Response(JSON.stringify({}), { status: 200 });
      return new Response("", { status: 429 });
    });
    const crm = await getCrmAdapter(deps);
    expect(crm.enabled).toBe(true);
    expect((await crm.ping()).status).toBe("authentication_failed");
    const invalid = await crm.getTribunePurchases!({ domain: "shop.ir", businessName: "s" });
    expect(invalid.status).toBe("unknown");
    expect(invalid.integrationStatus).toBe("service_unavailable");
  });

  it("customer found and purchases none", async () => {
    vi.mocked(readSetting).mockImplementation(async (_db, key) => {
      if (key === "crm.enabled") return true;
      if (key === "crm.liveHttpEnabled") return true;
      if (key === "crm.baseUrl") return "https://crm.example.com";
      if (key === "crm.cacheTtlMinutes") return 60;
      return null;
    });
    vi.mocked(readSecret).mockResolvedValue("tok");
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const u = String(input);
      if (u.includes("tribune-purchases")) return new Response(null, { status: 404 });
      if (u.includes("/customers")) {
        return Response.json({ id: "c1", name: "مشتری", dealsCount: 0, domain: "shop.ir" });
      }
      return new Response("", { status: 200 });
    });
    const crm = await getCrmAdapter(deps);
    const p = await crm.getTribunePurchases!({ domain: "shop.ir", businessName: "s" });
    expect(p.status).toBe("none");
    expect(p.purchaseCount).toBe(0);
    const hit = await crm.findCustomer({ domain: "shop.ir", businessName: "s" });
    expect(hit?.id).toBe("c1");
  });
});