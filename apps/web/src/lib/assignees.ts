import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useCan } from "./auth";

export interface Assignee { id: string; name: string; role: string }

/** کارشناسان قابل اساین؛ فقط برای نقش‌های عملیاتی خوانده می‌شود. */
export function useAssignees() {
  const can = useCan();
  return useQuery({ queryKey: ["assignees"], queryFn: () => api<Assignee[]>("/requests/assignees"), enabled: can("pipeline.work"), staleTime: 5 * 60_000 });
}

/** گزینه‌های انتخاب مسئول؛ مسئول فعلی (حتی اگر غیرفعال شده) همیشه در فهرست می‌ماند تا خالی نمایش داده نشود. */
export function assigneeSelectOptions(list: Assignee[] | undefined, current: { id: string | null; name: string | null }, emptyLabel: string) {
  const opts: { value: string; label: string; avatar?: string }[] = (list ?? []).map((a) => ({ value: a.id, label: a.name, avatar: a.name }));
  if (current.id && !opts.some((o) => o.value === current.id)) opts.unshift({ value: current.id, label: `${current.name ?? "کاربر"} (غیرفعال)`, avatar: current.name ?? undefined });
  if (!current.id) opts.unshift({ value: "", label: emptyLabel });
  return opts;
}
