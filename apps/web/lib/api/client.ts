import { toast } from '../toast';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

const VISITOR_STORAGE_KEY = 'alooshomal_visitor';

/**
 * The business workspace the user selected in the panel header. Sent on every
 * request so module-scoped APIs (accommodations, CRM, …) act on that workspace.
 */
export const WORKSPACE_STORAGE_KEY = 'alooshomal_workspace';

function getWorkspaceId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Single-flight refresh promise. When several requests fail with 401 at the
 * same moment they all await the same token exchange instead of racing and
 * burning the (rotating) refresh token.
 */
let refreshInFlight: Promise<boolean> | null = null;

interface RefreshResult {
  accessToken: string;
  refreshToken: string;
}

async function refreshSession(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      // The refresh token lives in an HttpOnly cookie, so the request only has
      // to ask for a rotation — no token is read or sent by JS.
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) return false;
      const payload = (await response.json()) as { data?: RefreshResult };
      if (!payload?.data?.accessToken) return false;
      window.localStorage.setItem('alooshomal_token', payload.data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/**
 * A random per-browser id used to attribute likes without requiring login.
 * Persisted in localStorage so a visitor can only like an item once.
 */
function getVisitorId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `v-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      window.localStorage.setItem(VISITOR_STORAGE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await send<T>(path, options, 0);
  return parse<T>(response);
}

/**
 * POST to a same-origin Next.js route while reusing the API client's auth
 * handling (Bearer from localStorage, one silent refresh + retry on 401).
 *
 * Some operations must go through the web server instead of the API origin —
 * e.g. `/api/proxy/site-theme`, which also purges the cached root layout.
 * Those used to call `fetch` directly with `useAuth().token`; once the access
 * token expired, that stale value produced an «Unauthorized» response even
 * though the refresh cookie was still valid. Routing them through this helper
 * keeps them on the same rotation path as every other API call.
 */
async function postSameOrigin<T>(path: string, body?: unknown): Promise<T> {
  const response = await send<T>(
    path,
    { method: 'POST', body: JSON.stringify(body ?? {}) },
    0,
    '',
  );
  return parse<T>(response);
}

/**
 * Performs the request, transparently refreshing an expired access token once.
 * A 401 with a stored refresh token triggers a silent rotation and one retry;
 * a second 401 (or no refresh token) is surfaced to the caller so it can send
 * the user back to the login page.
 */
async function send<T>(
  path: string,
  options: RequestInit,
  attempt: number,
  baseUrl: string = API_URL,
): Promise<Response> {
  const token =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('alooshomal_token')
      : null;

  const visitorId = getVisitorId();
  const workspaceId = getWorkspaceId();

  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      // FormData sets its own multipart boundary; only default to JSON when the
      // caller hasn't supplied a body form.
      ...(options.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(visitorId ? { 'x-visitor-id': visitorId } : {}),
      ...(workspaceId ? { 'x-workspace-id': workspaceId } : {}),
      ...(options.headers ?? {}),
    },
    // Required so the HttpOnly refresh cookie is sent to the API origin.
    credentials: 'include',
    cache: 'no-store',
  });

  const isAuthEndpoint =
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/phone/') ||
    path.startsWith('/auth/register');

  if (response.status === 401 && attempt === 0 && !isAuthEndpoint) {
    const refreshed = await refreshSession();
    if (refreshed) {
      // Keep the same base URL: same-origin routes must stay on the web
      // server after the refresh, not jump to the API origin.
      return send<T>(path, options, 1, baseUrl);
    }
    // Refresh failed: clear the dead session so the UI can redirect to login.
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('alooshomal_token');
      window.dispatchEvent(new Event('alooshomal:session-expired'));
    }
  }
  return response;
}

async function parse<T>(response: Response): Promise<T> {

  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | { message?: string; code?: string }
    | null;

  if (!response.ok) {
    const message =
      payload && 'message' in payload && payload.message
        ? Array.isArray(payload.message)
          ? payload.message.join('، ')
          : String(payload.message)
        : 'خطا در ارتباط با سرور';
    const code =
      payload && 'code' in payload && typeof payload.code === 'string'
        ? payload.code
        : undefined;
    const error = new ApiError(message, response.status, code);
    // Surface every failed request as a dismissible bubble (10s) so no error
    // passes silently — the page-level banner remains for inline context.
    if (typeof window !== 'undefined') {
      toast.error(message, 'خطا');
    }
    throw error;
  }

  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as ApiEnvelope<T>).data;
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string, headers?: HeadersInit) =>
    request<T>(path, headers ? { headers } : {}),
  post: <T>(path: string, body?: unknown, headers?: HeadersInit) =>
    request<T>(path, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
      ...(headers ? { headers } : {}),
    }),
  /** POST to a same-origin Next.js route with the same auth/refresh handling. */
  postSameOrigin,
  put: <T>(path: string, body?: unknown, headers?: HeadersInit) =>
    request<T>(path, {
      method: 'PUT',
      body: JSON.stringify(body ?? {}),
      ...(headers ? { headers } : {}),
    }),
  patch: <T>(path: string, body?: unknown, headers?: HeadersInit) =>
    request<T>(path, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
      ...(headers ? { headers } : {}),
    }),
  delete: <T>(path: string, headers?: HeadersInit) =>
    request<T>(path, { method: 'DELETE', ...(headers ? { headers } : {}) }),
  /** multipart/form-data POST (file uploads). */
  upload: <T>(path: string, body: FormData) =>
    request<T>(path, { method: 'POST', body }),
  /** Authenticated file download (CSV/Excel exports). */
  download: async (path: string, filename: string) => {
    const response = await send<Blob>(path, {}, 0);
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as
        | { message?: string | string[] }
        | null;
      const message = payload?.message
        ? Array.isArray(payload.message)
          ? payload.message.join('، ')
          : payload.message
        : 'دانلود فایل ناموفق بود';
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
