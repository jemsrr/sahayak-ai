// Without VITE_API_URL, a production build talks to the server it was loaded from (single-service deploy).
const DEFAULT_API_URL = import.meta.env.DEV ? 'http://localhost:5000' : window.location.origin;
export const API_URL = (import.meta.env.VITE_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function send(path, { method = 'GET', body, form, signal } = {}, token) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers,
      body: payload,
      signal,
      credentials: path.startsWith('/auth/') ? 'include' : 'omit', // only sign-in uses the session cookie
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(`Can't reach the API at ${API_URL}. Is the server running?`, 0);
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data);
  return data;
}

// ---------- The signed-in session ----------
// The access token lives only in this variable, never in browser storage, and lasts 15 minutes. A cookie that
// scripts can't read fetches the next one (see server/src/services/sessions.js).
const RENEW_EARLY_MS = 30_000;
let session = null; // { token, expiresAt }
let renewing = null;
const listeners = new Set();

/** Calls listener({ user, org }) when someone signs in or their session is renewed, and listener(null) when it has ended. */
export function onSession(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setSession(data) {
  session = data && { token: data.token, expiresAt: Date.now() + data.expiresIn * 1000 };
  listeners.forEach((listener) => listener(data && { user: data.user, org: data.org }));
}

/** Fetches a new access token with the session cookie. Callers at the same moment share one request. */
export function renewSession() {
  renewing ??= send('/auth/refresh', { method: 'POST' })
    .then((data) => {
      if (!data) throw new ApiError('Please log in to continue.', 401);
      setSession(data);
    })
    .catch((err) => {
      if (err.status === 401) setSession(null);
      throw err;
    })
    .finally(() => {
      renewing = null;
    });
  return renewing;
}

/** A token that is still valid. Throws a 401 ApiError when nobody is signed in. */
export async function getToken() {
  if (!session || session.expiresAt - Date.now() < RENEW_EARLY_MS) await renewSession();
  return session.token;
}

/** Signs in with an endpoint that answers with a new session: login, register or accepting an invite. */
export async function signIn(path, body) {
  setSession(await send(path, { method: 'POST', body }));
}

/** @param {{ everywhere?: boolean }} [options] everywhere: on all of the user's devices */
export async function signOut({ everywhere = false } = {}) {
  if (everywhere) await api('/auth/logout-all', { method: 'POST' });
  else await send('/auth/logout', { method: 'POST' });
  setSession(null);
}

/** For pages that work without signing in. */
export const publicApi = (path, body) => send(path, { method: 'POST', body });

/**
 * Small fetch wrapper for the dashboard API.
 * @param {string} path e.g. "/bots"
 * @param {{ method?: string, body?: any, form?: FormData, signal?: AbortSignal }} [options]
 */
export async function api(path, options) {
  const token = await getToken();
  try {
    return await send(path, options, token);
  } catch (err) {
    if (err.status !== 401) throw err;
    // The session ended on the server, or the token ran out earlier than expected. Renewing tells which one it is.
    if (session?.token === token) await renewSession();
    return send(path, options, await getToken());
  }
}

try {
  localStorage.removeItem('sahayak_token'); // older versions kept a 7-day login here
} catch {
  /* storage blocked */
}
