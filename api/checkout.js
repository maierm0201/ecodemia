// api/checkout.js — creates a Stripe Checkout session for reader support and
// returns its URL. The support page (/support, /de/unterstuetzen) calls this
// with fetch() and then sends the browser to Stripe's hosted checkout page, so
// no card data and no Stripe script ever touch ecodemia.org.
//
// Request:  POST application/json { mode: "monthly" | "once", amount: 3–400 (whole euros), lang: "en" | "de" }
// Response: 200 { url } or 4xx/5xx { error } (generic messages only)
//
// Environment variables (set in Vercel, never in the repository):
//   STRIPE_SECRET_KEY        restricted key: Checkout Sessions write, Prices read
//   STRIPE_PRODUCT_MONTHLY   prod_… of "Ecodemia Support (monthly)"
//   STRIPE_PRODUCT_ONCE      prod_… of "Ecodemia Support (one-time)"
//   STRIPE_REQUIRE_TERMS     optional, "1" = supporters must accept the terms of use on
//                            Stripe's page (needs the terms URL set in Stripe first)
//   STRIPE_BRAND_ICON_FILE   optional, file_… of the checkout icon (Stripe → Checkout → Implement)
//
// Security: same-origin requests only, amount and mode validated here (the
// browser's values are never trusted), a best-effort rate limit per IP, and
// nothing personal is logged. Monthly support uses one €1/month price with the
// amount as quantity; one-time support gets an inline price for the amount.

const MIN_EUR = 3;
const MAX_EUR = 400;
const STRIPE_API = 'https://api.stripe.com/v1';
const PAGE = { en: '/support', de: '/de/unterstuetzen' };
const THANKS = { en: '/support/thanks', de: '/de/unterstuetzen/danke' };

const { siteOrigin, sameOrigin, limiter, readBody, reply } = require('./_shared.js');

const WINDOW_MS = 10 * 60 * 1000;
const tooMany = limiter(10, WINDOW_MS);

// ─── Legal texts shown on Stripe's page and printed on the invoice PDF
const VAT = 'Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung. / No VAT charged (Austrian small business scheme).';
const SELLER = 'Michael Maier, Einzelunternehmer · Ecodemia · Stiftingtalstraße 71/7, 8010 Graz, Österreich · info@ecodemia.org · +43 678 7836598';
const LEGAL = {
  de: {
    terms: o => 'Ich stimme den [Nutzungsbedingungen](' + o + '/de/nutzungsbedingungen) zu und habe die [Widerrufsbelehrung](' + o + '/de/nutzungsbedingungen#ruecktritt) zur Kenntnis genommen.',
    monthly: a => a + ' € pro Monat, erstmals heute, danach jeden Monat bis zur Kündigung. Jederzeit zum Ende des Abrechnungsmonats kündbar. 14 Tage Rücktrittsrecht.',
    once: a => 'Einmalige Zahlung von ' + a + ' €, keine Verlängerung. 14 Tage Rücktrittsrecht.',
    footer: (o, monthly) => VAT + '\n' + SELLER + '\n\n' +
      'Vertragsbestätigung: ' + (monthly
        ? 'Monatliche Unterstützung von Ecodemia (Abonnement). Läuft bis zur Kündigung; jederzeit kündbar zum Ende des Abrechnungsmonats unter ' + o + '/de/kundenservice oder per E-Mail.'
        : 'Einmalige Unterstützung von Ecodemia, keine Verlängerung.') +
      ' Alle Artikel bleiben für alle frei lesbar. Beschwerden: info@ecodemia.org. Nutzungsbedingungen: ' + o + '/de/nutzungsbedingungen\n\n' +
      'Widerrufsbelehrung: Sie können binnen 14 Tagen ab Vertragsabschluss ohne Angabe von Gründen zurücktreten. Dazu genügt eine eindeutige Erklärung an uns (Post, E-Mail, Telefon wie oben) oder online unter ' + o + '/de/vertrag-widerrufen; dort erhalten Sie sofort eine Eingangsbestätigung per E-Mail. Zur Fristwahrung reicht die rechtzeitige Absendung. Wir erstatten alle Zahlungen spätestens binnen 14 Tagen ab Eingang der Erklärung, ohne Abzug und über dasselbe Zahlungsmittel.\n\n' +
      'Muster-Widerrufsformular: An Michael Maier, Ecodemia, Stiftingtalstraße 71/7, 8010 Graz, info@ecodemia.org: Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung: Unterstützung von Ecodemia. Bestellt am (*): / Name: / Anschrift: / Unterschrift (nur auf Papier): / Datum: (*) Unzutreffendes streichen.',
  },
  en: {
    terms: o => 'I agree to the [Terms of use](' + o + '/terms) and have taken note of the [right of withdrawal](' + o + '/terms#withdrawal).',
    monthly: a => '€' + a + ' per month, first charged today, then every month until you cancel. Cancel any time, effective at the end of the billing month. 14-day right of withdrawal.',
    once: a => 'One-time payment of €' + a + ', no renewal. 14-day right of withdrawal.',
    footer: (o, monthly) => VAT + '\n' + SELLER + '\n\n' +
      'Contract confirmation: ' + (monthly
        ? 'Monthly support for Ecodemia (subscription). Runs until cancelled; cancel any time, effective at the end of the billing month, at ' + o + '/customer-support or by email.'
        : 'One-time support for Ecodemia, no renewal.') +
      ' Every article stays free to read for everyone. Complaints: info@ecodemia.org. Terms: ' + o + '/terms\n\n' +
      'Right of withdrawal: You may withdraw within 14 days of concluding the contract without giving a reason. An unequivocal statement to us is enough (post, email, phone as above), or online at ' + o + '/withdraw, where you receive a confirmation of receipt by email at once. Sending it in time meets the deadline. We refund all payments within 14 days of receiving the statement at the latest, without deduction and by the same means of payment.\n\n' +
      'Model withdrawal form: To Michael Maier, Ecodemia, Stiftingtalstraße 71/7, 8010 Graz, info@ecodemia.org: I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract for the provision of the following service: support for Ecodemia. Ordered on (*): / Name: / Address: / Signature (paper only): / Date: (*) Delete as appropriate.',
  },
};

// ─── Stripe REST helpers (no SDK, no dependency)
function form(params, prefix, out) {
  out = out || new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? prefix + '[' + k + ']' : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(method, path, params) {
  const res = await fetch(STRIPE_API + path + (method === 'GET' && params ? '?' + form(params) : ''), {
    method,
    headers: {
      Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
      // Pinned so that Stripe API changes never alter this function unexpectedly
      'Stripe-Version': '2026-11-18.endive',
    },
    body: method === 'POST' ? form(params) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    // Type and code only: Stripe error messages can echo request values
    const err = new Error('Stripe ' + res.status + ' ' + (e.type || '') + ' ' + (e.code || ''));
    err.status = res.status;
    throw err;
  }
  return data;
}

// Monthly EUR prices on the monthly product, cached for 10 minutes: { cents: price_id }
let priceCache = { at: 0, map: null };
async function monthlyPrices(product) {
  if (priceCache.map && Date.now() - priceCache.at < WINDOW_MS) return priceCache.map;
  const list = await stripe('GET', '/prices', { product, active: true, type: 'recurring', limit: 100 });
  const map = {};
  for (const p of list.data || []) {
    if (p.currency === 'eur' && p.recurring && p.recurring.interval === 'month' &&
        p.recurring.interval_count === 1 && p.unit_amount && p.billing_scheme === 'per_unit') {
      map[p.unit_amount] = p.id;
    }
  }
  priceCache = { at: Date.now(), map };
  return map;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'method' });
  }

  // Same-origin only: the browser's Origin must match the host this function runs on
  if (!sameOrigin(req)) return reply(res, 403, { error: 'origin' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reply(res, 415, { error: 'type' });

  if (tooMany(req)) return reply(res, 429, { error: 'rate' });

  const { STRIPE_SECRET_KEY, STRIPE_PRODUCT_MONTHLY, STRIPE_PRODUCT_ONCE } = process.env;
  if (!STRIPE_SECRET_KEY || !STRIPE_PRODUCT_MONTHLY || !STRIPE_PRODUCT_ONCE) {
    return reply(res, 503, { error: 'unavailable' });
  }

  const body = readBody(req);
  if (!body) return reply(res, 400, { error: 'input' });
  const mode = body.mode === 'monthly' ? 'monthly' : body.mode === 'once' ? 'once' : null;
  const lang = body.lang === 'de' ? 'de' : 'en';
  const amount = body.amount;
  if (!mode || !Number.isInteger(amount) || amount < MIN_EUR || amount > MAX_EUR) {
    return reply(res, 400, { error: 'input' });
  }
  const cents = amount * 100;
  const origin = siteOrigin(req);
  const monthly = mode === 'monthly';
  const requireTerms = process.env.STRIPE_REQUIRE_TERMS === '1';
  const footer = LEGAL[lang].footer(origin, monthly);

  const session = {
    locale: lang,
    success_url: origin + THANKS[lang] + '?type=' + mode,
    cancel_url: origin + PAGE[lang] + '?status=cancelled',
    billing_address_collection: 'auto',
    // Optional name field, so invoices can be addressed to the supporter
    name_collection: { individual: { enabled: true, optional: true } },
    // Terms checkbox on Stripe's page. Only works once the terms URL is set in Stripe
    // (Settings → Public details), so it is switched on with STRIPE_REQUIRE_TERMS=1.
    consent_collection: requireTerms ? { terms_of_service: 'required' } : undefined,
    // Summary right at the pay button (§ 8(1) FAGG) and terms links in the buyer's language
    custom_text: {
      submit: { message: LEGAL[lang][mode](amount) },
      terms_of_service_acceptance: requireTerms ? { message: LEGAL[lang].terms(origin) } : undefined,
    },
    // Design of the "Full page 1" checkout configured in Stripe (Checkout → Checkouts).
    // The icon is a Stripe file ID, which differs between sandbox and live account.
    ui_mode: 'hosted_page',
    integration_identifier: 'hosted_web_0001',
    origin_context: 'web',
    branding_settings: {
      background_color: '#ffffff',
      button_color: '#0b3d2b',
      font_family: 'default',
      border_style: 'rounded',
      icon: /^file_\w+$/.test(process.env.STRIPE_BRAND_ICON_FILE || '')
        ? { type: 'file', file: process.env.STRIPE_BRAND_ICON_FILE } : undefined,
    },
    metadata: { source: 'support-page', lang },
  };

  try {
    if (monthly) {
      // Monthly support = the €1/month price × quantity (the amount in euros). One price
      // for everyone means supporters can raise or lower their amount themselves in the
      // Stripe customer portal ("change quantities"), which allows only one monthly price
      // per product. Falls back to an inline €1 price if the €1 price is missing.
      const unit = (await monthlyPrices(STRIPE_PRODUCT_MONTHLY))[100];
      Object.assign(session, {
        mode: 'subscription',
        line_items: [unit ? { price: unit, quantity: amount } : {
          quantity: amount,
          price_data: { currency: 'eur', product: STRIPE_PRODUCT_MONTHLY, unit_amount: 100, recurring: { interval: 'month' } },
        }],
        subscription_data: { metadata: { source: 'support-page', lang }, invoice_settings: { footer } },
      });
    } else {
      Object.assign(session, {
        mode: 'payment',
        submit_type: 'pay',
        line_items: [{ quantity: 1, price_data: { currency: 'eur', product: STRIPE_PRODUCT_ONCE, unit_amount: cents } }],
        customer_creation: 'always',
        invoice_creation: { enabled: true, invoice_data: { footer, metadata: { source: 'support-page', lang } } },
      });
    }
    const s = await stripe('POST', '/checkout/sessions', session);
    // Only Stripe's own checkout host (update this if a custom checkout domain is set up in Stripe)
    if (!s.url || !/^https:\/\/checkout\.stripe\.com\//.test(s.url)) throw new Error('Stripe returned no checkout URL');
    return reply(res, 200, { url: s.url });
  } catch (err) {
    console.error('checkout failed:', err.message);
    return reply(res, 502, { error: 'stripe' });
  }
};
