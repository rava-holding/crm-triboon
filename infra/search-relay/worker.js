// رلهٔ جست‌وجو روی Cloudflare Workers: سرور تریبون (که IP‌اش در Serper/SerpAPI مسدود است) درخواست را به این Worker می‌دهد
// و Worker از شبکهٔ Cloudflare به سرویس می‌رساند. فقط میزبان‌های فهرست‌شده؛ آدرس یک پیشوند محرمانه (PREFIX) دارد.
// آدرس نهایی در تریبون: https://<نام-worker>.<حساب>.workers.dev/<PREFIX>   و مسیرها: /serper/…  /serpapi/…
const HOSTS = { serper: "https://google.serper.dev", serpapi: "https://serpapi.com" };
const DROP = ["x-forwarded-for", "x-real-ip", "cf-connecting-ip", "true-client-ip", "forwarded", "x-forwarded-host", "x-forwarded-proto"];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean); // [PREFIX, service, ...rest]
    if (!env.PREFIX || parts[0] !== env.PREFIX) return new Response("not found", { status: 404 });
    const base = HOSTS[parts[1]];
    if (!base) return new Response("not found", { status: 404 });
    const headers = new Headers(req.headers);
    for (const h of DROP) headers.delete(h);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : req.body;
    return fetch(`${base}/${parts.slice(2).join("/")}${url.search}`, { method: req.method, headers, body });
  },
};
