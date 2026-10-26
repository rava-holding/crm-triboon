import type { Hono } from "hono";
import { INTERNAL_KEY } from "../lib/request-context";

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
export interface ApiResult { status: number; data: any }

/**
 * فراخوانی درون‌فرایندی همان API وب با توکن خود کاربر؛ بنابراین RBAC، اعتبارسنجی و audit دقیقاً مثل پنل است.
 * هدر داخلی فقط برای برچسب «از طریق MCP» در audit/تاریخچه است و بیرون از فرایند جعل‌شدنی نیست.
 */
export function internalClient(api: Hono<any>, bearer: string, tool: string) {
  return async (method: Method, path: string, opts: { query?: Record<string, unknown>; body?: unknown } = {}): Promise<ApiResult> => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    const res = await api.request(`http://internal${path}${qs.size ? `?${qs}` : ""}`, {
      method,
      headers: {
        authorization: `Bearer ${bearer}`, accept: "application/json", "x-internal-key": INTERNAL_KEY, "x-via": "mcp", "x-mcp-tool": tool,
        ...(method === "GET" ? {} : { "content-type": "application/json" }),
      },
      body: method === "GET" ? undefined : JSON.stringify(opts.body ?? {}),
    });
    const text = await res.text();
    let data: unknown = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* پاسخ غیر JSON */ }
    return { status: res.status, data };
  };
}
export type Client = ReturnType<typeof internalClient>;
