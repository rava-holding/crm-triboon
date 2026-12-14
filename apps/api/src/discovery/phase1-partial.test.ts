import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createServer } from "../server";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { resetAiModelCache } from "./aisearch";
import { useFetchTransportForTests } from "../lib/safe-fetch";
useFetchTransportForTests();

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("discovery phase1 partial save and citations", () => {
  const { db, close } = createDb(url!);
  let app: ReturnType<typeof createServer>["app"];
  const req = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(path, { method: init.method ?? "GET", headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) }, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
  const json = async (r: Response) => (await r.json()) as any;
  let admin: string;
  const alive = new Set<string>();

  const mockFetch = () => vi.stubGlobal("fetch", async (input: string | URL | Request, _init?: RequestInit) => {
    const u = String(input);
    if (u.includes("openrouter.ai") && u.endsWith("/chat/completions")) {
      return Response.json({
        model: "google/gemini-2.5-flash",
        choices: [{
          message: {
            content: JSON.stringify({ shops: [{ name: "فروش", domain: "shop.ir", reason: "ok" }] }),
            annotations: [{ type: "url_citation", url_citation: {} }, { type: "url_citation", url_citation: { url: "https://shop.ir/x", title: "t" } }],
          },
        }],
        usage: { prompt_tokens: 5000, completion_tokens: 20, cost: 0.01 },
      });
    }
    if (u.includes("openrouter.ai") && u.endsWith("/models")) return Response.json({ data: [{ id: "google/gemini-2.5-flash", name: "G" }] });
    const host = (() => { try { return new URL(u).hostname; } catch { return ""; } })();
    if (alive.has(host)) return new Response("<html>ok</html>");
    throw new Error("ENOTFOUND");
  });

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    ({ app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false }));
    admin = (await req("/api/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    await req("/api/settings/ai.openrouterApiKey", { method: "PUT", cookie: admin, body: { value: "sk-test" } });
    await req("/api/settings/ai.model", { method: "PUT", cookie: admin, body: { value: "google/gemini-2.5-flash" } });
    await req("/api/settings/discovery.enrichTop", { method: "PUT", cookie: admin, body: { value: 0 } });
    await req("/api/settings/seo.checkTop", { method: "PUT", cookie: admin, body: { value: 0 } });
  });
  afterEach(() => { vi.unstubAllGlobals(); alive.clear(); resetAiModelCache(); delete process.env.JOB_DEADLINE_MS; });
  afterAll(async () => { await close(); });

  it("survives annotations with missing url (job 55 class)", async () => {
    mockFetch();
    alive.add("shop.ir");
    const id = (await json(await req("/api/requests", { method: "POST", cookie: admin, body: { title: "کیبورد" } }))).id;
    await req(`/api/discovery/${id}/queries`, { method: "PUT", cookie: admin, body: { queries: ["کیبورد"] } });
    expect((await req("/api/discovery/start", { method: "POST", cookie: admin, body: { requestId: id, overrides: { fetchSites: false, maxResults: 1, sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: ["google/gemini-2.5-flash"] } } } })).status).toBe(202);
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
      const d = await json(await req(`/api/discovery/${id}`, { cookie: admin }));
      if (d.job?.status === "done") {
        expect(d.candidates.some((c: any) => c.domain === "shop.ir")).toBe(true);
        return;
      }
      if (d.job?.status === "failed") throw new Error(JSON.stringify(d.job.log));
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("timeout");
  });

});