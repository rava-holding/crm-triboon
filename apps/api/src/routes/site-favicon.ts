import { Hono } from "hono";
import type { AppDeps } from "../context";
import { requireAuth } from "../auth/middleware";
import { fetchSiteFavicon } from "../lib/site-favicon";

/** فاوآیکون دامنه — کش حافظه، safeFetch با محافظ SSRF؛ بدون Serper/AI. */
export function siteFaviconRoutes(deps: AppDeps) {
  const app = new Hono();
  app.use("*", requireAuth(deps));
  app.get("/", async (c) => {
    const domain = String(c.req.query("domain") ?? "").trim();
    if (!domain || domain.length > 253) return c.body(null, 400);
    const hit = await fetchSiteFavicon(domain, c.req.raw.signal);
    if (!hit) return c.body(null, 404);
    return new Response(hit.body, {
      status: 200,
      headers: {
        "content-type": hit.contentType,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "cache-control": "private, max-age=86400",
      },
    });
  });
  return app;
}