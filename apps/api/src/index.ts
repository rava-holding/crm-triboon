import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { isProduction, requireEnv } from "./env";
import { parseMasterKey } from "./lib/secrets";

const { db } = createDb(requireEnv("DATABASE_URL"));
const app = createApp({
  db,
  secretKey: parseMasterKey(requireEnv("APP_SECRET_KEY")),
  secureCookies: isProduction(),
});

const port = Number(process.env.API_PORT ?? 8787);
const hostname = process.env.API_HOST ?? "127.0.0.1";
serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`API on http://${hostname}:${port}/api`);
});
