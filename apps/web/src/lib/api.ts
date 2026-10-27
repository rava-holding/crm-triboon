import type { ApiErrorBody } from "@triboon/shared";

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>, public body?: Record<string, unknown>) {
    super(message);
  }
}

/** رویداد پایان نشست: RequireAuth گوش می‌دهد و کاربر را با حفظ صفحهٔ فعلی به ورود می‌برد. */
export const SESSION_EXPIRED = "tb:session-expired";
const expired = (status: number, path: string) => {
  if (status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SESSION_EXPIRED));
};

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
    expired(res.status, path);
    const body = data as ApiErrorBody | null;
    throw new ApiError(res.status, body?.error ?? `خطای ${res.status}`, body?.fields, (data ?? undefined) as Record<string, unknown> | undefined);
  }
  return data as T;
}

/** آپلود فایل (multipart)؛ فقط برای پیوست‌ها. */
export async function uploadFile<T>(path: string, file: File | Blob, method: "POST" | "PUT" = "POST"): Promise<T> {
  const form = new FormData();
  form.append("file", file, (file as File).name ?? "file");
  let res: Response;
  try { res = await fetch(`/api${path}`, { method, credentials: "same-origin", body: form }); }
  catch { throw new ApiError(0, "ارتباط با سرور برقرار نشد"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) { expired(res.status, path); throw new ApiError(res.status, (data as ApiErrorBody | null)?.error ?? `خطای ${res.status}`); }
  return data as T;
}
