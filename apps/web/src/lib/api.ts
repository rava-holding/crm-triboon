import type { ApiErrorBody } from "@triboon/shared";

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

/** درخواست به API هم‌مبدأ؛ کوکی نشست خودکار فرستاده می‌شود. خطاها پیام فارسی سرور را دارند. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: method === "GET" ? undefined : { "content-type": "application/json" },
      // درخواست‌های تغییردهنده همیشه بدنهٔ JSON دارند (بخشی از دفاع CSRF سمت سرور)
      body: method === "GET" ? undefined : JSON.stringify(init.body ?? {}),
    });
  } catch {
    throw new ApiError(0, "ارتباط با سرور برقرار نشد");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const body = data as ApiErrorBody | null;
    throw new ApiError(res.status, body?.error ?? `خطای ${res.status}`, body?.fields);
  }
  return data as T;
}
