import { DEMO } from './demo.ts';

/** Error of a server call. `status` 0 with code `network` means that no answer arrived. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;
interface RequestOptions { query?: Query; body?: unknown; signal?: AbortSignal; timeout?: number }

const config = { server: '', token: null as string | null, onUnauthorized: () => {}, client: 'web' as string, fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, init) };

/** `server` is an origin (optionally with a path) without trailing slash; '' = same origin as the page. */
export function configureApi(next: Partial<typeof config>): void { Object.assign(config, next); }

/** Names that only exist at home. There a certificate is rare, so http is meant when nothing else is typed. */
const HOME = /^((127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+([:/]|$)|[^.:/]+([:/]|$)|[^:/]+\.(local|lan|home|box|internal|localhost)([:/]|$))/i;

/** Accepts what people type ("todo.example.org", "http://192.168.1.5:8080/") and returns the base URL, or null. */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${HOME.test(text) ? 'http' : 'https'}://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function apiUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null) params.set(k, String(v));
  const search = params.size ? `?${params}` : '';
  return `${config.server}/api/v1${path}${search}`;
}

/** The server's web address, for links that other people open. */
export function publicUrl(): string { return config.server || location.origin + import.meta.env.BASE_URL.replace(/\/$/, ''); }

async function send(method: string, path: string, { query, body, signal, timeout = 30_000 }: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { 'X-Dumpit-Client': config.client };
  const token = config.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const raw = body instanceof FormData || body instanceof Blob;
  if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
  const limit = AbortSignal.timeout(timeout);
  let res: Response;
  try {
    res = await config.fetch(apiUrl(path, query), {
      method, headers, signal: signal ? AbortSignal.any([signal, limit]) : limit,
      ...(body === undefined ? {} : { body: raw ? (body as BodyInit) : JSON.stringify(body) }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(0, 'network', e instanceof Error ? e.message : String(e));
  }
  if (res.ok) return res;
  const error = await res.json().then((j) => (j as { error?: { code?: string; message?: string } }).error, () => undefined);
  // A login attempt also answers 401; only a rejected session token ends the session.
  if (res.status === 401 && token && token === config.token && !path.startsWith('/auth/')) config.onUnauthorized();
  throw new ApiError(res.status, error?.code ?? `http_${res.status}`, error?.message ?? res.statusText);
}

async function json<T>(method: string, path: string, options?: RequestOptions): Promise<T> {
  const res = await send(method, path, options);
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    // Typical for a wrong server address: some other web page answers with HTML.
    throw new ApiError(res.status, 'bad_response', 'The server did not answer with JSON');
  }
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => json<T>('GET', path, { query, signal }),
  post: <T = void>(path: string, body: unknown = {}, timeout?: number) => json<T>('POST', path, { body, timeout }),
  patch: <T = void>(path: string, body: unknown) => json<T>('PATCH', path, { body }),
  put: <T = void>(path: string, body: unknown) => json<T>('PUT', path, { body }),
  delete: <T = void>(path: string, body?: unknown) => json<T>('DELETE', path, { body }),
  /** Multipart upload; `field` is the name of the file part. */
  upload<T>(path: string, file: File | Blob, name = file instanceof File ? file.name : 'file', field = 'file') {
    const form = new FormData();
    form.append(field, file, name);
    return json<T>('POST', path, { body: form, timeout: 30 * 60_000 });
  },
  /** For downloads (exports, backups): the token travels in the header, so a plain link does not work. */
  blob: (path: string, query?: Query) => send('GET', path, { query, timeout: 10 * 60_000 }).then((r) => r.blob()).catch((e: unknown) => {
    throw e instanceof ApiError ? e : new ApiError(0, 'network', String(e)); // the connection broke in the middle of the body
  }),
};

/** Upload that reports its progress (0 to 1), which `fetch` cannot. */
export function uploadFile<T>(path: string, file: File, options: { signal: AbortSignal; onProgress(share: number): void }): Promise<T> {
  if (DEMO) return Promise.reject(new ApiError(501, 'demo', 'Not available in the demo'));
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl(path));
    xhr.setRequestHeader('X-Dumpit-Client', config.client);
    if (config.token) xhr.setRequestHeader('Authorization', `Bearer ${config.token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) options.onProgress(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Upload failed'));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Upload cancelled'));
    xhr.onload = () => {
      let body: (T & { error?: { code?: string; message?: string } }) | undefined;
      try { body = JSON.parse(xhr.responseText); } catch { /* handled below */ }
      if (xhr.status >= 200 && xhr.status < 300 && body) return resolve(body);
      if (xhr.status === 401) config.onUnauthorized();
      reject(new ApiError(xhr.status, body?.error?.code ?? (body ? `http_${xhr.status}` : 'bad_response'), body?.error?.message ?? xhr.statusText));
    };
    options.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
