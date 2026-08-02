const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

async function parseError(res: Response): Promise<never> {
  const body = await res.json().catch(() => ({ message: res.statusText }));
  throw new ApiError(res.status, body.message ?? "Request failed", body.issues);
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}/api${path}`);
  if (!res.ok) await parseError(res);
  return res.json();
}

export async function apiPost<T>(path: string, data: unknown): Promise<T> {
  const res = await fetch(`${API_URL}/api${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) await parseError(res);
  if (res.status === 204) return undefined as T;
  return res.json();
}

/**
 * Authenticated fetch helper. Retries once after a silent token refresh
 * (via the httpOnly refresh cookie) if the access token has expired.
 */
export function createAuthClient(
  getAccessToken: () => string | null,
  refresh: () => Promise<string | null>,
) {
  async function request<T>(
    path: string,
    options: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const run = async (token: string | null) => {
      const res = await fetch(`${API_URL}/api${path}`, {
        method: options.method ?? "GET",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      return res;
    };

    let res = await run(getAccessToken());
    if (res.status === 401) {
      const newToken = await refresh();
      if (newToken) {
        res = await run(newToken);
      }
    }
    if (!res.ok) await parseError(res);
    if (res.status === 204) return undefined as T;
    return res.json();
  }

  return {
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body }),
    patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
    del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  };
}
