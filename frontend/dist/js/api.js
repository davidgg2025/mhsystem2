const meta = document.querySelector('meta[name="x-local-token"]');
const LOCAL_TOKEN = meta ? meta.content : '';

function baseHeaders(method, json = true) {
  const headers = { Accept: 'application/json' };
  if (json) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-Local-Token'] = LOCAL_TOKEN;
  return headers;
}

async function parseError(res) {
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    try { data = { error: { message: await res.text() } }; } catch (e2) { data = null; }
  }
  const info = data && data.error ? data.error : {};
  const err = new Error(info.message || `请求失败（HTTP ${res.status}）`);
  err.status = res.status;
  err.code = info.code || '';
  err.details = info.details || null;
  return err;
}

async function request(method, path, body, opts = {}) {
  const init = { method, headers: baseHeaders(method, true) };
  if (body !== undefined && body !== null) init.body = JSON.stringify(body);
  let res;
  try {
    res = await fetch(path, init);
  } catch (e) {
    throw new Error('无法连接到本机服务，请确认平台进程仍在运行。');
  }
  if (!res.ok) throw await parseError(res);
  if (opts.text) return res.text();
  return res.json();
}

// 合并同一时刻发出的相同 GET，避免全局外壳与页面/通知中心重复请求；请求结束即移除，不缓存旧数据。
const inflightGets = new Map();

function get(path) {
  if (inflightGets.has(path)) return inflightGets.get(path);
  const p = request('GET', path).finally(() => {
    if (inflightGets.get(path) === p) inflightGets.delete(path);
  });
  inflightGets.set(path, p);
  return p;
}

function mutate(method, path, body) {
  inflightGets.clear();
  return request(method, path, body);
}

export const api = {
  get,
  post: (path, body) => mutate('POST', path, body === undefined ? {} : body),
  put: (path, body) => mutate('PUT', path, body),
  del: (path) => mutate('DELETE', path),
  async postForm(path, formData) {
    const headers = baseHeaders('POST', false);
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers, body: formData });
    } catch (e) {
      throw new Error('无法连接到本机服务，请确认平台进程仍在运行。');
    }
    if (!res.ok) throw await parseError(res);
    return res.json();
  },
  async download(path, { method = 'GET', body, fallbackName = 'download.json' } = {}) {
    const init = { method, headers: baseHeaders(method, true) };
    if (body !== undefined) init.body = JSON.stringify(body);
    let res;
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
