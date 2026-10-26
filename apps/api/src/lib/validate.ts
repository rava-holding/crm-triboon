export const isUuid = (s: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const intParam = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
