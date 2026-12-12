/** نام نمایشی کاندید — بدون URL خام در عنوان */
export function normalizeDiscoveryCandidateName(name: string, domain: string): string {
  const host = domain.replace(/^www\./i, "").toLowerCase();
  let n = name.trim();
  if (!n) return host || domain;
  if (/^https?:\/\//i.test(n)) {
    const short = host.split(".")[0];
    return (short && short.length >= 2 ? short : host).slice(0, 120);
  }
  const lower = n.toLowerCase();
  if (lower.includes(host) && (lower.includes("http") || n.length > host.length + 12)) {
    const short = host.split(".")[0];
    return (short && short.length >= 2 ? short : host).slice(0, 120);
  }
  return n.slice(0, 120);
}