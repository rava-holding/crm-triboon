/** POST unpipeline با نسخهٔ تازهٔ پیش‌نمایش (مطابق UI). */
export async function unpipelinePost(
  call: (path: string, init?: { method?: string; body?: unknown; cookie?: string }) => Promise<Response> | Response,
  json: (res: Response) => Promise<Record<string, unknown>>,
  leadId: string,
  cookie: string,
  opts?: { reason?: string; version?: string },
) {
  const prev = await json(await call(`/leads/${leadId}/unpipeline-preview`, { cookie }));
  const version = opts?.version ?? (prev.version as string);
  const body: { version: string; reason?: string } = { version };
  if (opts?.reason) body.reason = opts.reason;
  return call(`/leads/${leadId}/unpipeline`, { method: "POST", cookie, body });
}