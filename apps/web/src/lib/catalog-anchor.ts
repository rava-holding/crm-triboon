import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
export function useCatalogAnchor(requestId: number | null, supplierId: string | undefined, domain: string | null, name: string, webId?: number) {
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
      return candidateId;
    },
  });
}