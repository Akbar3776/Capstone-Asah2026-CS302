export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: {
      fieldErrors?: Record<string, string[]>;
    };
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export interface ApiFetchOptions extends RequestInit {
  skipUnauthorizedEvent?: boolean;
}

export async function apiFetch<T>(path: string, init?: ApiFetchOptions): Promise<T> {
  const { skipUnauthorizedEvent = false, headers: customHeaders, body, ...rest } = init ?? {};
  const headers = new Headers(customHeaders);
  if (typeof body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...rest,
    body,
    headers,
    credentials: "same-origin",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const parsed: unknown = isJson ? await res.json().catch(() => undefined) : undefined;

  if (!res.ok) {
    if (res.status === 401 && !skipUnauthorizedEvent) {
      for (const listener of unauthorizedListeners) {
        listener();
      }
    }
    const payload = (parsed ?? {}) as ApiErrorPayload;
    const code = payload.error?.code ?? "HTTP_ERROR";
    const message = payload.error?.message ?? `Permintaan gagal (${res.status}).`;
    const fieldErrors = payload.error?.details?.fieldErrors ?? {};
    throw new ApiError(res.status, code, message, fieldErrors);
  }

  return parsed as T;
}
