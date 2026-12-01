// api/stripe-webhook.js — Stripe calls this after a checkout and when monthly support ends.
//
//   checkout.session.completed      boxes ticked on the support page (session metadata)
//                                   → Brevo sends the confirmation email
//   customer.subscription.deleted   monthly support ended → off the supporter lists
//
// Environment variables (set in Vercel, never in the repository):
//   STRIPE_WEBHOOK_SECRET   whsec_… of this endpoint
//   STRIPE_WEBHOOK_KEY      restricted key with Customers: Read only
//   (and the Brevo variables in _lists.js)
//
// Only events with a valid Stripe signature are read. Nothing personal is logged.
const crypto = require('crypto');
const { siteOrigin, reply } = require('./_shared.js');
const { configured, confirmEmail, removeVoice, validEmail } = require('./_lists.js');

const TOLERANCE_S = 300;
const MAX_BYTES = 512 * 1024;

// The signature covers the exact bytes, so the body is read unparsed
async function rawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BYTES) throw new Error('too large');
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

function validSignature(raw, header, secret) {
  let t = '';
  const sigs = [];
  for (const part of String(header || '').split(',')) {
    const i = part.indexOf('=');
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === 't') t = v;
    if (k === 'v1') sigs.push(v);
  }
  if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return false;
  const want = crypto.createHmac('sha256', secret).update(t + '.').update(raw).digest();
  return sigs.some(s => {
    const got = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, 'hex') : null;
    return got && crypto.timingSafeEqual(got, want);
  });
}

async function customerEmail(id) {
  if (!/^cus_\w+$/.test(id || '')) return '';
  const res = await fetch('https://api.stripe.com/v1/customers/' + id, {
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_WEBHOOK_KEY, 'Stripe-Version': '2026-11-18.endive' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return '';
  if (!res.ok) throw new Error('Stripe ' + res.status);
  const c = await res.json();
  return c.deleted ? '' : c.email || '';
}

async function handle(event, req) {
  const o = (event.data && event.data.object) || {};
  if (event.type === 'checkout.session.completed') {
    const m = o.metadata || {};
    if (m.source !== 'support-page') return;
    const kinds = [];
    if (m.newsletter === '1') kinds.push('news');
    if (m.voice === '1' && o.mode === 'subscription') kinds.push('voice');
    const email = (o.customer_details && o.customer_details.email) || '';
    const lang = m.lang === 'de' ? 'de' : 'en';
    if (!kinds.length || !validEmail(email)) return;
    if (!configured(lang)) throw new Error('lists not configured');
    await confirmEmail(email, kinds, lang, siteOrigin(req));
  } else if (event.type === 'customer.subscription.deleted') {
    const email = await customerEmail(typeof o.customer === 'string' ? o.customer : o.customer && o.customer.id);
    if (validEmail(email)) await removeVoice(email);
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'method' });
  }
  const { STRIPE_WEBHOOK_SECRET, STRIPE_WEBHOOK_KEY } = process.env;
  if (!STRIPE_WEBHOOK_SECRET || !STRIPE_WEBHOOK_KEY) return reply(res, 503, { error: 'unavailable' });

  let event;
  try {
    const raw = await rawBody(req);
    if (!validSignature(raw, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET)) return reply(res, 400, { error: 'signature' });
    event = JSON.parse(raw.toString('utf8'));
  } catch {
    return reply(res, 400, { error: 'input' });
  }
  try {
    await handle(event, req);
  } catch (err) {
    // 500 makes Stripe try again later
    console.error('webhook failed:', event.type, err.message);
    return reply(res, 500, { error: 'failed' });
  }
  return reply(res, 200, { received: true });
};

// Keep the body unparsed where the platform supports this switch
module.exports.config = { api: { bodyParser: false } };
