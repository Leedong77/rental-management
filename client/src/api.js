// quiet: 실패해도 alert를 띄우지 않는다 (화면이 직접 안내할 때)
async function request(method, url, body, { quiet = false } = {}) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch('/api' + url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error || `요청 실패 (${res.status})`;
    if (!quiet) alert(msg);
    throw Object.assign(new Error(msg), { status: res.status });
  }
  if (method !== 'GET') window.dispatchEvent(new Event('ledger:changed'));
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  getQuiet: (u) => request('GET', u, undefined, { quiet: true }),
  post: (u, b) => request('POST', u, b),
  put: (u, b) => request('PUT', u, b),
  del: (u) => request('DELETE', u),
};

export const won = (n) => (Number(n) || 0).toLocaleString('ko-KR') + '원';
export const man = (n) => {
  const v = Number(n) || 0;
  if (v >= 10000 && v % 10000 === 0) return (v / 10000).toLocaleString('ko-KR') + '만원';
  return won(v);
};
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const monthStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  return monthStr(new Date(y, m - 1 + n, 1));
};
export const fileSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.ceil(b / 1024) + 'KB');
