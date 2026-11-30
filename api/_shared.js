// api/_shared.js — helpers for the functions in this folder. Files starting with
// "_" are not turned into endpoints by Vercel.

const SITE = 'https://www.ecodemia.org';

// The origin this deployment is allowed to use. Production is always the canonical
// domain, so nothing depends on request headers there. Previews use the host names
// Vercel provides; without VERCEL_ENV (local tests) the request's own host is used.
function siteOrigin(req) {
  if (process.env.VERCEL_ENV === 'production') return SITE;
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  if (!process.env.VERCEL_ENV) return (/^localhost(:|$)|^127\.0\.0\.1(:|$)/.test(host) ? 'http://' : 'https://') + host;
  const own = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean);
  return 'https://' + (own.includes(host) ? host : own[0]);
}

// Browser requests from our own pages only
function sameOrigin(req) { return (req.headers.origin || '') === siteOrigin(req); }

// Best-effort rate limit per serverless instance (add a Vercel Firewall rule for a hard limit)
function limiter(max, windowMs) {
  const hits = new Map();
  return (req) => {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const now = Date.now();
    const list = (hits.get(ip) || []).filter(t => now - t < windowMs);
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return list.length > max;
  };
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return null; }
}

function reply(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

module.exports = { SITE, siteOrigin, sameOrigin, limiter, readBody, reply };
