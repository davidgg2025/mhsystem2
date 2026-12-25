export interface ApiError extends Error {
  status?: number;
  code?: string;
  details?: unknown;
}

const meta = document.querySelector<HTMLMetaElement>('meta[name="x-local-token"]');
const LOCAL_TOKEN = meta ? meta.content : '';

function baseHeaders(method: string, json = true): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (json) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-Local-Token'] = LOCAL_TOKEN;
  return headers;
}

async function parseError(res: Response): Promise<ApiError> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch (e) {
    try { data = { error: { message: await res.text() } }; } catch (e2) { data = null; }
  }
  const info = (data && typeof data === 'object' && 'error' in data
    ? (data as { error?: { message?: string; code?: string; details?: unknown } }).error
    : null) || {};
  const err = new Error(info.message || `请求失败（HTTP ${res.status}）`) as ApiError;
  err.status = res.status;
  err.code = info.code || '';
  err.details = info.details ?? null;
  return err;
}

async function request<T = unknown>(method: string, path: string, body?: unknown, opts: { text?: boolean } = {}): Promise<T> {
  const init: RequestInit = { method, headers: baseHeaders(method, true) };
  if (body !== undefined && body !== null) init.body = JSON.stringify(body);
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    throw new Error('无法连接到本机服务，请确认平台进程仍在运行。');
  }
  if (!res.ok) throw await parseError(res);
  if (opts.text) return (await res.text()) as T;
  return (await res.json()) as T;
}

// 合并同一时刻发出的相同 GET，避免全局外壳与页面/通知中心重复请求；请求结束即移除，不缓存旧数据。
const inflightGets = new Map<string, Promise<unknown>>();

function get<T = unknown>(path: string): Promise<T> {
  if (inflightGets.has(path)) return inflightGets.get(path) as Promise<T>;
  const p = request<T>('GET', path).finally(() => {
    if (inflightGets.get(path) === p) inflightGets.delete(path);
  });
  inflightGets.set(path, p);
  return p;
}

function mutate<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  inflightGets.clear();
  return request<T>(method, path, body);
}

export const api = {
  get,
  post: <T = unknown>(path: string, body?: unknown) => mutate<T>('POST', path, body === undefined ? {} : body),
  put: <T = unknown>(path: string, body?: unknown) => mutate<T>('PUT', path, body),
  del: <T = unknown>(path: string) => mutate<T>('DELETE', path),
  async postForm<T = unknown>(path: string, formData: FormData): Promise<T> {
    const headers = baseHeaders('POST', false);
    let res: Response;
    try {
      res = await fetch(path, { method: 'POST', headers, body: formData });
    } catch (e) {
      throw new Error('无法连接到本机服务，请确认平台进程仍在运行。');
    }
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as T;
  },
  async download(path: string, { method = 'GET', body, fallbackName = 'download.json' }: { method?: string; body?: unknown; fallbackName?: string } = {}): Promise<string> {
    const init: RequestInit = { method, headers: baseHeaders(method, true) };
    if (body !== undefined) init.body = JSON.stringify(body);
    let res: Response;
    try {
      res = await fetch(path, init);
    } catch (e) {
      throw new Error('无法连接到本机服务，请确认平台进程仍在运行。');
    }
    if (!res.ok) throw await parseError(res);
    const blob = await res.blob();
    let filename = fallbackName;
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/i);
    if (m) filename = m[1];
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    return filename;
  },
};

export { LOCAL_TOKEN };
