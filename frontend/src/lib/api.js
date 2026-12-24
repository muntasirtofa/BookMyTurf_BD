export class ApiError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields ?? {}; }
}

/** True in the GitHub Pages preview, which has no server behind it. */
export const PREVIEW = import.meta.env.MODE === 'pages';

export async function api(path, { method = 'GET', body, signal } = {}) {
  if (PREVIEW) return (await import('../preview/answer.js')).answer(path, method);
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, signal,
      headers: { 'X-BMT': '1', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, typeof data?.detail === 'string' ? data.detail : 'The service is not responding. Please try again in a moment.', data?.fields);
  return data;
}

export const post = (path, body) => api(path, { method: 'POST', body });

/** Payment pages are either our own checkout or SSLCommerz. */
export function goToPayment(url, navigate) {
  if (url.startsWith('/')) navigate(url);
  else if (new URL(url).hostname.endsWith('.sslcommerz.com')) location.assign(url);
  else throw new ApiError(0, 'The payment page address looks wrong, so we stopped. You have not been charged.');
}

/** Only ever send people back to a page on this site. */
export const safeNext = (next) => (next && /^\/(?![/\\])/.test(next) ? next : null);
