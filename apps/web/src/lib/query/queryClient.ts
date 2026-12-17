import { QueryClient } from '@tanstack/react-query';

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429, 502, 503, 504]);

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
        gcTime: 5 * 60 * 1000,
        retry: (failureCount, error) => {
          const status = Number(
            (error as { status?: unknown; response?: { status?: unknown } })?.status ??
              (error as { response?: { status?: unknown } })?.response?.status,
          );
          if (NON_RETRYABLE_STATUSES.has(status)) return false;
          return failureCount < 1;
        },
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

export const queryClient = makeQueryClient();

export function resetQueryCache(): void {
  queryClient.cancelQueries().catch(() => {});
  queryClient.clear();
}
