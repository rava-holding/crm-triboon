import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "./api";
// Group card resolutions into one refresh so the drawer and bulk actions see saved reports.
const refreshes = new WeakMap<QueryClient, Map<number, number>>();
function refreshResults(client: QueryClient, requestId: number) {
  const timers = refreshes.get(client) ?? new Map<number, number>();
  refreshes.set(client, timers);
  window.clearTimeout(timers.get(requestId));
  timers.set(requestId, window.setTimeout(() => {
    timers.delete(requestId);
    void client.invalidateQueries({ queryKey: ["discovery", requestId] });
  }, 150));
}

export function useCatalogAnchor(requestId: number | null, supplierId: string | undefined, domain: string | null, name: string, webId?: number) {
  const client = useQueryClient();
  const need = !!requestId && !!supplierId && !!domain && !webId;
  return useQuery({
    queryKey: ["catalog-anchor", requestId, supplierId, domain],
    enabled: need,
    staleTime: 300_000,
    queryFn: async () => {
      const { candidateId } = await api<{ candidateId: number }>(`/discovery/${requestId}/catalog-anchor`, {
        method: "POST",
        body: { supplierId, domain, name },
      });
      if (requestId) refreshResults(client, requestId);
      return candidateId;
    },
  });
}