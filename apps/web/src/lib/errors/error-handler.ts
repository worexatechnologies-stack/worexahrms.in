export interface NormalizedApiError {
  status: number;
  message: string;
  details?: unknown;
}

export function extractApiErrorMessage(
  err: unknown,
  fallback = 'Request failed',
): NormalizedApiError {
  const anyErr = err as { response?: { status?: number; data?: any }; message?: string } | null;
  const status = Number(anyErr?.response?.status ?? 500);
  const message = String(
    anyErr?.response?.data?.message ||
      anyErr?.response?.data?.error ||
      anyErr?.message ||
      fallback,
  );
  return { status, message, details: anyErr?.response?.data };
}
