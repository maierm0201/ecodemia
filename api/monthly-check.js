// api/monthly-check.js — runs on the 1st of each month (Vercel Cron, see vercel.json).
// Uses every API key once with a harmless read request, so that unused keys do not
// expire, and emails a short status report to info@ecodemia.org. If the report does not
// arrive, the withdrawal key itself may be broken: then test /withdraw by hand.
//
// Environment variables (set in Vercel, never in the repository):
//   CRON_SECRET   random string; Vercel sends it as "Authorization: Bearer …"
//   and the keys already used by checkout.js, withdraw.js, _lists.js and stripe-webhook.js
//
// Reads no personal data; the report contains only status lines and list sizes.
const crypto = require('crypto');
const { reply } = require('./_shared.js');

const INBOX = 'info@ecodemia.org';
const T = 8000;

async function get(url, headers) {
  const res = await fetch(url, { headers: Object.assign({ Accept: 'application/json' }, headers), signal: AbortSignal.timeout(T) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}
const brevo = (path, key) => get('https://api.brevo.com/v3' + path, { 'api-key': key });
const stripe = (path, key) => get('https://api.stripe.com/v1' + path, { Authorization: 'Bearer ' + key, 'Stripe-Version': '2026-11-18.endive' });

// One check: { name, ok, note }
async function check(name, key, fn) {
  if (!key) return { name, ok: false, note: 'not set' };
  try {
    const r = await fn(key);
    return { name, ok: r.ok, note: r.ok ? (r.note || 'works') : 'error ' + r.status };
  } catch (err) {
    return { name, ok: false, note: 'no answer (' + err.name + ')' };
  }
}

function authorised(req) {
  const want = 'Bearer ' + (process.env.CRON_SECRET || '');
  const got = String(req.headers.authorization || '');
  if (!process.env.CRON_SECRET || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

module.exports = async (req, res) => {
  if (!authorised(req)) return reply(res, 401, { error: 'auth' });
  const env = process.env;

  const lists = [['Newsletter EN', 'BREVO_LIST_NEWS_EN'], ['Newsletter DE', 'BREVO_LIST_NEWS_DE'],
    ['Supporter voice EN', 'BREVO_LIST_VOICE_EN'], ['Supporter voice DE', 'BREVO_LIST_VOICE_DE']];
  const results = await Promise.all([
    check('Brevo key for withdrawal emails (BREVO_API_KEY)', env.BREVO_API_KEY, async k => brevo('/smtp/blockedContacts?limit=1', k)),
    check('Brevo key for lists (BREVO_LISTS_KEY)', env.BREVO_LISTS_KEY, async k => {
      const sizes = [];
      let ok = true, status = 200;
      for (const [label, v] of lists) {
        if (!/^\d+$/.test(env[v] || '')) { ok = false; status = 'list number ' + v + ' missing'; continue; }
        const r = await brevo('/contacts/lists/' + env[v], k);
        if (!r.ok) { ok = false; status = r.status; continue; }
        sizes.push(label + ': ' + (r.data.uniqueSubscribers ?? r.data.totalSubscribers ?? '?'));
      }
      return { ok, status, note: 'works; contacts ' + sizes.join(', ') };
    }),
    check('Stripe key for checkout (STRIPE_SECRET_KEY)', env.STRIPE_SECRET_KEY, async k => stripe('/prices?limit=1', k)),
    check('Stripe key for the webhook (STRIPE_WEBHOOK_KEY)', env.STRIPE_WEBHOOK_KEY, async k => stripe('/customers?limit=1', k)),
  ]);
  const settings = [['STRIPE_WEBHOOK_SECRET', 'Stripe webhook signing secret'], ['WITHDRAW_FROM', 'sender of withdrawal emails'],
    ['BREVO_DOI_EN', 'confirmation template EN'], ['BREVO_DOI_DE', 'confirmation template DE']]
    .map(([v, label]) => ({ name: label + ' (' + v + ')', ok: !!env[v], note: env[v] ? 'set' : 'not set' }));
  const all = results.concat(settings);
  const failed = all.filter(r => !r.ok);
  results.forEach(r => console.log('monthly check:', r.name, r.ok ? 'ok' : 'FAILED ' + r.note));

  const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/Vienna' });
  const text = (failed.length
    ? 'ACTION NEEDED: ' + failed.length + ' check(s) failed. Renew or fix the key in Brevo or Stripe, put it into Vercel (Production) and redeploy.\n\n'
    : 'All checks passed.\n\n') +
    all.map(r => (r.ok ? '[ok]     ' : '[FAILED] ') + r.name + ': ' + r.note).join('\n') +
    '\n\nThis email is sent with the withdrawal key, so its arrival also shows that withdrawal confirmations can be sent. ' +
    'Remember: Brevo keys expire on their set date (around 1 December 2027). Once a year, test the withdrawal form by hand.\n';

  let sent = false;
  if (env.BREVO_API_KEY && env.WITHDRAW_FROM) {
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'Ecodemia check', email: env.WITHDRAW_FROM }, to: [{ email: INBOX }],
          subject: (failed.length ? 'ACTION NEEDED: ' : '') + 'Ecodemia monthly check, ' + month, textContent: text }),
        signal: AbortSignal.timeout(T),
      });
      sent = r.ok;
      if (!r.ok) console.error('monthly check: report not sent', r.status);
    } catch (err) { console.error('monthly check: report not sent', err.name); }
  }
  return reply(res, failed.length || !sent ? 500 : 200, { ok: !failed.length, sent, failed: failed.map(r => r.name) });
};
