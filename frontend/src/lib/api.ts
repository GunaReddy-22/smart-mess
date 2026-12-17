const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
const WS_BASE = (import.meta.env.VITE_WS_URL ?? '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (!API_BASE || /^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function wsUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (WS_BASE) return `${WS_BASE}${cleanPath}`;
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsBase}${cleanPath}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${cleanPath}`;
}

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;

  constructor(status: number, code: string, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(init.headers as Record<string, string> | undefined),
  };

  const res = await fetch(apiUrl(path), {
    ...init,
    credentials: 'include',
    headers,
  });

  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errObj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    throw new ApiError(
      res.status,
      String(errObj.error ?? 'REQUEST_FAILED'),
      String(errObj.message ?? 'Something went wrong. Please try again.'),
      errObj
    );
  }

  return body as T;
}
