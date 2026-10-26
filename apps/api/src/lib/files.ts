/** انواع فایل مجاز برای پیوست‌ها؛ نوع از روی محتوا (magic bytes) تشخیص داده می‌شود، نه نام فایل. */
export const ATTACH_MAX = 5 * 1024 * 1024;
export const ATTACH_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 4).toString("hex") === "89504e47" },
  "image/jpeg": { ext: "jpg", magic: (b) => b.subarray(0, 3).toString("hex") === "ffd8ff" },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  "image/gif": { ext: "gif", magic: (b) => b.subarray(0, 3).toString() === "GIF" },
  "application/pdf": { ext: "pdf", magic: (b) => b.subarray(0, 4).toString() === "%PDF" },
};
export const sniffMime = (b: Buffer) => Object.entries(ATTACH_TYPES).find(([, t]) => t.magic(b)) ?? null;
export const cleanFilename = (name: string, fallbackExt: string) => name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, "_").slice(0, 120) || `file.${fallbackExt}`;

/** پاسخ امن برای نمایش فایل: بدون اجرای اسکریپت و بدون حدس نوع. */
export const fileResponse = (a: { data: Buffer; mime: string; size: number; filename: string }) =>
  new Response(new Uint8Array(a.data), { headers: {
    "content-type": a.mime, "content-length": String(a.size), "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    "content-disposition": `${a.mime.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
    "cache-control": "private, max-age=3600",
  } });
