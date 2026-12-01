// api/subscribe.js — newsletter sign-up from the footer form (no payment needed).
// Brevo then sends a confirmation email (double opt-in, see _lists.js).
//
// Request:  POST application/json { email, lang: "en" | "de", website (honeypot) }
// Response: 200 { ok: true } or 4xx/5xx { error }. The answer is the same whether or
//           not the address is already on the list.
const { siteOrigin, sameOrigin, limiter, readBody, reply } = require('./_shared.js');
const { configured, confirmEmail, validEmail } = require('./_lists.js');

const tooMany = limiter(5, 60 * 60 * 1000);

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'method' });
  }
  if (!sameOrigin(req)) return reply(res, 403, { error: 'origin' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reply(res, 415, { error: 'type' });
  if (tooMany(req)) return reply(res, 429, { error: 'rate' });

  const body = readBody(req);
  if (!body || typeof body !== 'object') return reply(res, 400, { error: 'input' });
  const lang = body.lang === 'de' ? 'de' : 'en';
  if (!configured(lang)) return reply(res, 503, { error: 'unavailable' });
  // Filled only by bots: pretend it worked
  if (body.website) return reply(res, 200, { ok: true });
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!validEmail(email)) return reply(res, 400, { error: 'input' });

  try {
    await confirmEmail(email, ['news'], lang, siteOrigin(req));
  } catch (err) {
    console.error('newsletter sign-up failed:', err.message);
    return reply(res, 502, { error: 'mail' });
  }
  return reply(res, 200, { ok: true });
};
