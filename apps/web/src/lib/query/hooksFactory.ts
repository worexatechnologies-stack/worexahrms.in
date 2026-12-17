'use client';

import { useCallback } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { AxiosError, type AxiosRequestConfig } from 'axios';
import api from '@/lib/api/client';

export type QueryTag =
  | 'Auth'
  | 'Dashboard'
  | 'Employee'
  | 'Department'
  | 'Team'
  | 'Attendance'
  | 'Leave'
  | 'WFH'
  | 'Payroll'
  | 'Holiday'
  | 'Notification'
  | 'ActivityLogs'
  | 'Recruitment'
  | 'Performance'
  | 'Helpdesk'
  | 'AttendanceSheet'
  | 'Onboarding'
  | 'Documents';

export interface RequestSpec {
  url: string;
  method?: AxiosRequestConfig['method'];
  data?: any;
  body?: any;
  params?: Record<string, any>;
  headers?: Record<string, string>;
}

export interface ApiQueryOptions {
  skip?: boolean;
  pollingInterval?: number;
  refetchOnFocus?: boolean;
  refetchOnReconnect?: boolean;
  refetchOnMountOrArgChange?: boolean | number;
  staleTime?: number;
}

export interface ApiErrorShape {
  status?: number;
  data: any;
  message: string;
}

export type TriggerWithUnwrap<TArg, TData> = ((arg: TArg) => Promise<TData> & {
  unwrap: () => Promise<TData>;
}) &
  ((...args: TArg extends void ? [] : [TArg]) => Promise<TData> & {
    unwrap: () => Promise<TData>;
  });

function cleanQueryParams(params?: Record<string, any>): Record<string, any> | undefined {
  if (!params) return undefined;
  const clean: Record<string, any> = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      clean[k] = v;
    }
  });
  return clean;
}

export async function executeApiRequest<TData = any>(spec: RequestSpec): Promise<TData> {
  try {
    const payload = spec.data !== undefined ? spec.data : spec.body;
    const response = await api({
      url: spec.url,
      method: spec.method || 'GET',
      data: payload,
      params: cleanQueryParams(spec.params),
      headers: spec.headers,
    });
    return response.data as TData;
  } catch (err) {
    const axiosErr = err as AxiosError<any>;
    const errData = axiosErr.response?.data || { message: axiosErr.message };
    const message = errData?.message || axiosErr.message || 'Request failed';
    const enriched = Object.assign(new Error(message), {
      status: axiosErr.response?.status,
      data: errData,
    });
    throw enriched;
  }
}

export function createApiQuery<TArg = any, TData = any>(config: {
  tag: QueryTag;
  tags?: QueryTag[];
  buildRequest: (arg: TArg) => RequestSpec;
}) {
  const effectiveTags = config.tags?.length ? config.tags : [config.tag];
  return function useGeneratedQuery(
    arg?: TArg,
    options?: ApiQueryOptions,
  ): {
    data: TData | undefined;
    isFetching: boolean;
    isLoading: boolean;
    isSuccess: boolean;
    isError: boolean;
    error: ApiErrorShape | null;
    refetch: (_opts?: unknown) => Promise<any>;
  } {
    const spec = config.buildRequest((arg ?? undefined) as TArg);
    const cleanedParams = cleanQueryParams(spec.params);
    const pollMs =
      options?.pollingInterval && options.pollingInterval > 0 ? options.pollingInterval : false;

    const query = useQuery<TData, ApiErrorShape>({
      queryKey: [config.tag, spec.url, cleanedParams ?? null],
      queryFn: () => executeApiRequest<TData>(spec),
      meta: { tags: effectiveTags },
      enabled: !options?.skip,
      refetchInterval: pollMs
        ? (q) => {
            const errStatus = Number(q.state.error?.status);
            if (
              q.state.status === 'error' &&
              (errStatus === 502 || errStatus === 503 || errStatus === 504)
            ) {
              return Math.max(pollMs, 30_000);
            }
            return pollMs;
          }
        : false,
      refetchOnWindowFocus: options?.refetchOnFocus ?? false,
      refetchOnReconnect: options?.refetchOnReconnect ?? true,
      refetchOnMount: options?.refetchOnMountOrArgChange ? 'always' : true,
      ...(options?.staleTime !== undefined ? { staleTime: options.staleTime } : {}),
    });

  const refetch = useCallback(() => query.refetch(), [query.refetch]);

  return {
    data: query.data,
    isFetching: query.isFetching,
    isLoading: query.isLoading,
    isSuccess: query.isSuccess,
    isError: query.isError,
    error: query.error ?? null,
    refetch,
  };
  };
}

export function createApiMutation<TArg = any, TData = any>(config: {
  buildRequest: (arg: TArg) => RequestSpec;
  invalidateTags?: QueryTag[];
}) {
  return function useGeneratedMutation(): readonly [
    TriggerWithUnwrap<TArg, TData>,
    {
      isLoading: boolean;
      isPending: boolean;
      isSuccess: boolean;
      isError: boolean;
      error: ApiErrorShape | null;
      data: TData | undefined;
      reset: UseMutationResult<TData, ApiErrorShape, TArg>['reset'];
    },
  ] {
    const qc = useQueryClient();

    const mutation = useMutation<TData, ApiErrorShape, TArg>({
      mutationFn: (arg: TArg) => executeApiRequest<TData>(config.buildRequest(arg)),
      onSuccess: async () => {
        if (!config.invalidateTags?.length) return;
        const targets = config.invalidateTags;
        await qc.invalidateQueries({
          predicate: (query) => {
            const qTags = (query.meta?.tags as QueryTag[] | undefined) || [
              query.queryKey[0] as QueryTag,
            ];
            return targets.some((tag) => qTags.includes(tag));
          },
        });
      },
    });

    const trigger = useCallback(
      (arg?: TArg) => {
        const promise = mutation.mutateAsync(arg as TArg) as Promise<TData> & {
          unwrap: () => Promise<TData>;
        };
        promise.unwrap = () => promise;
        return promise;
      },
      [mutation.mutateAsync],
    ) as TriggerWithUnwrap<TArg, TData>;

    return [
      trigger,
      {
        isLoading: mutation.isPending,
        isPending: mutation.isPending,
        isSuccess: mutation.isSuccess,
        isError: mutation.isError,
        error: mutation.error ?? null,
        data: mutation.data,
        reset: mutation.reset,
      },
    ] as const;
  };
}
