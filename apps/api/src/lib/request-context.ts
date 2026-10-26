import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

export type Via = "web" | "mcp";
interface Ctx { via: Via; tool: string | null }

const store = new AsyncLocalStorage<Ctx>();

/** کلید داخلی فرایند: فقط فراخوانی‌های درون‌فرایندی MCP آن را می‌دانند، پس مبدأ «mcp» در audit جعل‌شدنی نیست. */
export const INTERNAL_KEY = randomBytes(16).toString("hex");

export const runWithContext = <T>(ctx: Ctx, fn: () => T): T => store.run(ctx, fn);
export const currentVia = (): Via => store.getStore()?.via ?? "web";
export const currentTool = (): string | null => store.getStore()?.tool ?? null;
