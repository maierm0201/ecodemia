// api/_lists.js — email lists at Brevo, used by subscribe.js and stripe-webhook.js.
//
// Every sign-up is a double opt-in: Brevo sends a confirmation email and adds the
// address to the list only after the click. There is one list per language, so the
// language of the page somebody signed up on decides which newsletter they receive.
//
// Environment variables (set in Vercel, never in the repository):
//   BREVO_LISTS_KEY          Brevo API key used only for contacts and lists
//   BREVO_LIST_NEWS_EN/_DE   list numbers of the newsletter
//   BREVO_LIST_VOICE_EN/_DE  list numbers of the monthly supporters who want to be consulted
//   BREVO_DOI_EN/_DE         template numbers of the confirmation email
//
// Nothing personal is logged.
const API = 'https://api.brevo.com/v3';
const CONFIRMED = { en: '/newsletter/confirmed', de: '/de/newsletter/bestaetigt' };

const num = name => (/^\d+$/.test(process.env[name] || '') ? Number(process.env[name]) : 0);
const listId = (kind, lang) => num('BREVO_LIST_' + kind.toUpperCase() + '_' + lang.toUpperCase());

// Both lists and the template of a language must be set, otherwise sign-up is off
function configured(lang) {
  return !!(process.env.BREVO_LISTS_KEY && num('BREVO_DOI_' + lang.toUpperCase()) &&
    listId('news', lang) && listId('voice', lang));
}

async function brevo(path, body) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_LISTS_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok) return true;
  const data = await res.json().catch(() => ({}));
  // Brevo's messages can contain the address, so anything like one is cut out
  const note = String(data.message || '').replace(/\S+@\S+/g, '[address]').slice(0, 160);
  const err = new Error('Brevo ' + res.status + ' ' + String(data.code || '') + ' ' + note);
  err.status = res.status;
  throw err;
}

// kinds: ['news'], ['voice'] or both → one confirmation email
function confirmEmail(email, kinds, lang, origin) {
  return brevo('/contacts/doubleOptinConfirmation', {
    email,
    includeListIds: kinds.map(k => listId(k, lang)),
    templateId: num('BREVO_DOI_' + lang.toUpperCase()),
    redirectionUrl: origin + CONFIRMED[lang],
  });
}

// Takes an address off the supporter lists in both languages. Not being on a list is fine.
async function removeVoice(email) {
  for (const id of [listId('voice', 'en'), listId('voice', 'de')].filter(Boolean)) {
    try { await brevo('/contacts/lists/' + id + '/contacts/remove', { emails: [email] }); }
    catch (err) { if (err.status !== 400 && err.status !== 404) throw err; }
  }
}

const validEmail = s => typeof s === 'string' && s.length <= 200 && /^[^\s@<>"(),:;\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s);

module.exports = { configured, confirmEmail, removeVoice, validEmail };
