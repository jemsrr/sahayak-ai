// Which websites may use the sign-in endpoints. They work with a cookie, so unlike the rest of the API
// (which needs a token that only the dashboard has) they must not answer to just any site.
import cors from 'cors';
import { env } from '../config/env.js';
import { forbidden } from '../utils/httpError.js';

const dashboards = new Set([...env.clientUrls, new URL(env.publicServerUrl).origin]);
const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/** @param {string} [origin] the Origin header @param {string} [host] the host this request was sent to */
export function isDashboardOrigin(origin, host) {
  if (dashboards.has(origin) || (!env.isProd && LOCALHOST.test(origin))) return true;
  return Boolean(host) && URL.canParse(origin) && new URL(origin).host === host; // a dashboard served by this server
}

const dashboardCors = cors({ origin: (origin, done) => done(null, isDashboardOrigin(origin)), credentials: true });
const anyWebsite = cors();

/** The chat widget runs on customers' websites, so the rest of the API answers to every origin. */
export const apiCors = (req, res, next) => (req.path.startsWith('/api/auth/') ? dashboardCors : anyWebsite)(req, res, next);

/** Turns away browsers on other websites. Requests without an Origin header don't come from a web page. */
export function dashboardOnly(req, _res, next) {
  const origin = req.get('origin');
  if (origin && !isDashboardOrigin(origin, req.host)) {
    throw forbidden('Sign-in is not allowed from this address. Add it to CLIENT_URL on the server.');
  }
  next();
}
