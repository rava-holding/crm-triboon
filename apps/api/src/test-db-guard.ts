/** فقط دیتابیس تست محلی — پس از بارگذاری env دوباره اعتبارسنجی شود. */
export function assertIsolatedTestDatabase(url: string | undefined): string {
  if (!url?.trim()) throw new Error("TEST_DATABASE_URL الزامی است");
  const normalized = url.replace(/^postgres:\/\//, "postgresql://");
  let u: URL;
  try {
    u = new URL(normalized);
  } catch {
    throw new Error("TEST_DATABASE_URL نامعتبر است");
  }
  const host = u.hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`اتصال تست فقط به localhost مجاز است (فعلی: ${host})`);
  }
  const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (!/test/i.test(db)) {
    throw new Error(`نام دیتابیس باید test داشته باشد (فعلی: ${db})`);
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL !== url) {
    process.env.DATABASE_URL = url;
  }
  return url;
}