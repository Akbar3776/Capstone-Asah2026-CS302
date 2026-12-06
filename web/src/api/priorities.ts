import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "../lib/api.ts";

export interface RefreshPrioritiesInput {
  customerIds?: string[];
  force?: boolean;
}

export interface RefreshPrioritiesResponse {
  updated: number;
  skipped: number;
  modelVersion: string | null;
}

export function refreshPriorities(
  payload: RefreshPrioritiesInput = {},
): Promise<RefreshPrioritiesResponse> {
  return apiFetch<RefreshPrioritiesResponse>("/api/priorities/refresh", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

const AI_UNAVAILABLE_BANNER =
  "Prioritas belum diperbarui karena layanan AI tidak tersedia. Label terakhir ditampilkan.";

export function usePriorityRefresh(invalidateKeys: readonly QueryKey[]) {
  const queryClient = useQueryClient();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);
  const didMountRef = useRef(false);

  const mutation = useMutation({
    mutationFn: (vars: { payload?: RefreshPrioritiesInput; manual: boolean }) =>
      refreshPriorities(vars.payload ?? {}),
    onSuccess: async (res, vars) => {
      setUnavailableMessage(null);
      if (vars.manual || res.updated > 0) {
        setStatusMessage(`Prioritas diperbarui (${res.updated} customer)`);
      }
      if (res.updated > 0 || vars.manual) {
        await Promise.all(
          invalidateKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
      }
    },
    onError: (err: unknown) => {
      setStatusMessage(null);
      if (err instanceof ApiError && err.status === 503) {
        setUnavailableMessage(AI_UNAVAILABLE_BANNER);
        return;
      }
      setUnavailableMessage(AI_UNAVAILABLE_BANNER);
    },
  });

  const { mutate, isPending } = mutation;

  useEffect(() => {
    if (didMountRef.current) {
      return;
    }
    didMountRef.current = true;
    mutate({ manual: false });
  }, [mutate]);

  return {
    isRefreshing: isPending,
    statusMessage,
    unavailableMessage,
    triggerRefresh: (payload?: RefreshPrioritiesInput) => {
      setStatusMessage(null);
      mutate({ payload, manual: true });
    },
  };
}
