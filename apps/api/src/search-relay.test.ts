import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error فایل جاوااسکریپت Worker است و تایپ ندارد
import worker from "../../../infra/search-relay/worker.js";

const env = { PREFIX: "s3cr3t" };
const call = (path: string, init: RequestInit = {}) => (worker as { fetch: (r: Request, e: typeof env) => Promise<Response> }).fetch(new Request(`https://relay.example.workers.dev${path}`, init), env);

describe("search relay worker", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("rejects a wrong prefix and unknown services", async () => {
    expect((await call("/wrong/serper/search", { method: "POST" })).status).toBe(404);
    expect((await call("/s3cr3t/evil/search", { method: "POST" })).status).toBe(404);
    expect((await call("/s3cr3t")).status).toBe(404);
  });
  it("forwards to the right host with the key and without client identity headers", async () => {
    let seen: { url: string; method: string; headers: Headers } | null = null;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { seen = { url, method: init.method!, headers: new Headers(init.headers) }; return new Response("{}"); });
    await call("/s3cr3t/serper/search", { method: "POST", headers: { "x-api-key": "k", "x-forwarded-for": "1.2.3.4", "cf-connecting-ip": "1.2.3.4", "content-type": "application/json" }, body: "{}" });
    expect(seen).toMatchObject({ url: "https://google.serper.dev/search", method: "POST" });
    expect(seen!.headers.get("x-api-key")).toBe("k");
    expect(seen!.headers.get("x-forwarded-for")).toBeNull();
    expect(seen!.headers.get("cf-connecting-ip")).toBeNull();
    await call("/s3cr3t/serpapi/search.json?q=a&api_key=k");
    expect(seen!.url).toBe("https://serpapi.com/search.json?q=a&api_key=k");
  });
});
