// api/withdraw.js — online withdrawal function (§ 13a FAGG). The page /withdraw
// (/de/vertrag-widerrufen) sends the statement here; we email it to ourselves and
// send the supporter an acknowledgement with its content, date and time.
//
// Request:  POST application/json { name, email, contract, website (honeypot), lang }
// Response: 200 { at, ack } or 4xx/5xx { error }
//
// Environment variables (set in Vercel, never in the repository):
//   BREVO_API_KEY   key of the mail service account used only for these emails
//   WITHDRAW_FROM   sender address on the domain verified there
//
// Nothing personal is logged. The refund itself is done by hand in Stripe.
const { sameOrigin, limiter, readBody, reply } = require('./_shared.js');

const INBOX = 'info@ecodemia.org';
const tooMany = limiter(5, 60 * 60 * 1000);

// One line of plain text; control characters and repeated spaces removed
function line(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : '';
}
// The acknowledgement goes to an address typed by the visitor, so the fields must not carry links
const hasLink = s => /:\/\/|www\.|<|>|\b[a-z0-9-]+\.(com|net|org|info|biz|ru|xyz|top|io|co)\b/i.test(s);
const validEmail = s => /^[^\s@<>"(),:;\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s);

async function send(mail) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    // Own List-Unsubscribe header: Brevo's would put the recipient on its block list,
    // and later withdrawal emails to that address would not be delivered
    body: JSON.stringify(Object.assign({
      sender: { name: 'Ecodemia', email: process.env.WITHDRAW_FROM },
      headers: { 'List-Unsubscribe': '<mailto:' + INBOX + '?subject=unsubscribe>' },
    }, mail)),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('mail ' + res.status);
}

// Brevo silently drops emails to addresses on its block list (for example after somebody
// clicked "unsubscribe"), so the list is handled before sending. Our own inbox is taken off
// the list; other people's addresses never are, they are only reported to us.
async function brevo(method, path) {
  const res = await fetch('https://api.brevo.com/v3' + path, {
    method,
    headers: { 'api-key': process.env.BREVO_API_KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok && res.status !== 404) throw new Error('blocklist ' + res.status);
  return res;
}
async function unblockInbox() {
  try { await brevo('DELETE', '/smtp/blockedContacts/' + encodeURIComponent(INBOX)); }
  catch (err) { console.error('withdrawal inbox check:', err.message); }
}
// true / false, or null if the list could not be read. Newest 500 entries.
async function isBlocked(email) {
  try {
    for (let offset = 0; offset < 500; offset += 100) {
      const data = await (await brevo('GET', '/smtp/blockedContacts?limit=100&sort=desc&offset=' + offset)).json();
      const list = data.contacts || [];
      if (list.some(c => String(c.email || '').toLowerCase() === email.toLowerCase())) return true;
      if (list.length < 100) break;
    }
    return false;
  } catch (err) {
    console.error('withdrawal block list:', err.message);
    return null;
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'method' });
  }
  if (!sameOrigin(req)) return reply(res, 403, { error: 'origin' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reply(res, 415, { error: 'type' });
  if (tooMany(req)) return reply(res, 429, { error: 'rate' });
  if (!process.env.BREVO_API_KEY || !process.env.WITHDRAW_FROM) return reply(res, 503, { error: 'unavailable' });

  const body = readBody(req);
  if (!body || typeof body !== 'object') return reply(res, 400, { error: 'input' });
  if (body.website) return reply(res, 400, { error: 'input' });
  const name = line(body.name, 100), email = line(body.email, 200), contract = line(body.contract, 150);
  const de = body.lang === 'de';
  if (!name || !contract || !validEmail(email) || hasLink(name) || hasLink(contract)) return reply(res, 400, { error: 'input' });

  const at = new Date().toLocaleString(de ? 'de-AT' : 'en-GB', { timeZone: 'Europe/Vienna', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' });
  const statement = de
    ? 'Hiermit widerrufe ich den von mir abgeschlossenen Vertrag über die Unterstützung von Ecodemia.\n\n' +
      'Name: ' + name + '\nE-Mail: ' + email + '\nVertrag: ' + contract + '\nEingegangen: ' + at
    : 'I hereby withdraw from my contract for supporting Ecodemia.\n\n' +
      'Name: ' + name + '\nEmail: ' + email + '\nContract: ' + contract + '\nReceived: ' + at;

  const [blocked] = await Promise.all([isBlocked(email), unblockInbox()]);
  const note = blocked === true
    ? 'ACTION NEEDED: the address is blocked at Brevo, so NO acknowledgement was sent. Please send it by hand now.'
    : blocked === null
      ? 'Acknowledgement is sent automatically, but the Brevo block list could not be checked: please make sure it was delivered.'
      : 'Acknowledgement is sent automatically.';

  try {
    await send({ to: [{ email: INBOX }], replyTo: { email, name }, subject: 'Widerruf / withdrawal: ' + contract,
      textContent: statement + '\n\nRefund within 14 days (Stripe) and cancel the subscription. ' + note });
  } catch (err) {
    console.error('withdrawal not delivered:', err.message);
    return reply(res, 502, { error: 'mail' });
  }

  let ack = blocked !== true;
  if (ack) try {
    await send({ to: [{ email }], replyTo: { email: INBOX, name: 'Ecodemia' },
      subject: de ? 'Eingangsbestätigung Ihres Widerrufs' : 'Confirmation of receipt of your withdrawal',
      textContent: (de
        ? 'Wir bestätigen den Eingang Ihrer Widerrufserklärung:\n\n' + statement +
          '\n\nBesteht das Rücktrittsrecht, erstatten wir Ihre Zahlung spätestens binnen 14 Tagen über dasselbe Zahlungsmittel. Sie haben diesen Widerruf nicht erklärt? Dann antworten Sie bitte auf diese E-Mail.\n\n'
        : 'We confirm receipt of your withdrawal statement:\n\n' + statement +
          '\n\nIf the right of withdrawal applies, we will refund your payment within 14 days at the latest, using the same means of payment. Did you not make this withdrawal? Then please reply to this email.\n\n') +
        'Michael Maier, Ecodemia\nStiftingtalstraße 71/7, 8010 Graz, Österreich\ninfo@ecodemia.org, +43 678 7836598' });
  } catch (err) {
    console.error('withdrawal acknowledgement failed:', err.message);
    ack = false;
    await send({ to: [{ email: INBOX }], subject: 'ACTION NEEDED, withdrawal without acknowledgement: ' + contract,
      textContent: 'The automatic acknowledgement could not be sent. Please send it by hand now.\n\n' + statement }).catch(() => {});
  }
  return reply(res, 200, { at, ack });
};
