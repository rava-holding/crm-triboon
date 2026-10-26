import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useCan } from "./auth";

export interface Assignee { id: string; name: string; role: string }

/** کارشناسان قابل اساین؛ فقط برای نقش‌های عملیاتی خوانده می‌شود. */
export function useAssignees() {
  const can = useCan();
  return useQuery({ queryKey: ["assignees"], queryFn: () => api<Assignee[]>("/requests/assignees"), enabled: can("pipeline.work"), staleTime: 5 * 60_000 });
}
