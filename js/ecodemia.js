// ecodemia.js — shared site code: header, footer, mobile menu, language, helpers.
// Every page sets <body data-page="…" data-cat="…"> and has <div id="site-header"></div>
// and <div id="site-footer"></div>. Page scripts use window.Eco.

(function () {
  'use strict';

  // ─── Language ──────────────────────────────────────────────────────────────
  // The language comes only from the URL: German pages live under /de/.
  // Built pages also carry it on <html data-lang>, plus data-page / data-slug.
  const R = window.EcoRoutes;
  const html = document.documentElement;
  const lang = (html.dataset.lang === 'de' || html.dataset.lang === 'en') ? html.dataset.lang : R.langOfPath(location.pathname);
  const isDE = lang === 'de';
  html.lang = lang;
  // The language used to be kept in localStorage; clear that old entry once.
  try { if (localStorage.getItem('ecodemia_lang') !== null) localStorage.removeItem('ecodemia_lang'); } catch (e) {}

  const SECTIONS = R.SECTIONS;

  // The current page in route-table terms: { key } or { article: slug }, null on 404
  const is404 = document.body && document.body.dataset.page === '404';
  const here = is404 ? null : html.dataset.slug ? { article: html.dataset.slug }
    : (html.dataset.pageKey ? { key: html.dataset.pageKey } : R.match(location.pathname));
  function hereUrl(l) { return here ? (here.article ? R.articleUrl(here.article, l) : R.url(here.key, l)) : R.url('home', l); }
  function href(key) { return R.url(key, lang); }
  // Point internal links (/article/…, /climate, /about#…) inside an element to this language
  function localizeLinks(el) {
    if (!isDE || !el) return;
    el.querySelectorAll('a[href^="/"]').forEach(a => a.setAttribute('href', R.localize(a.getAttribute('href'), lang)));
  }

  const T = {
    en: {
      climate: 'Climate', wildlife: 'Wildlife', energy: 'Energy', living: 'Living', tech: 'Tech', policy: 'Policy',
      live: 'Live', deepdives: 'Deep Dives', deepDive: 'Deep Dive', about: 'About', home: 'Home', menu: 'Menu', close: 'Close',
      tagline: 'Independent, bilingual reporting on climate, nature and the energy transition. Every article lists its sources.',
      sections: 'Sections', aboutHead: 'About', aboutUs: 'About Ecodemia', standards: 'Editorial standards',
      corrections: 'Corrections', vision: 'Vision', ownership: 'Ownership and funding', privacy: 'Privacy', terms: 'Terms of use', imprint: 'Imprint', support: 'Support us', supportShort: 'Support Us', service: 'Customer support', withdraw: 'Withdraw from contract',
      minRead: 'min read', sources: 'sources', source: 'source', checked: 'Checked', updated: 'Updated', published: 'Published', guest: 'Guest author:',
      follow: 'Follow Ecodemia', onNet: 'Ecodemia on',
      nlHead: 'Newsletter', nlText: 'The most important environmental news by email, free of charge.', nlEmail: 'Your email address', nlGo: 'Subscribe', nlPrivacy: 'Unsubscribe any time.', nlOk: 'Almost done: please click the link in the email we have just sent you.', nlBad: 'Please enter a valid email address.', nlRate: 'Too many attempts. Please try again later.', nlErr: 'That didn’t work. Please try again later.',
    },
    de: {
      climate: 'Klima', wildlife: 'Tierwelt', energy: 'Energie', living: 'Leben', tech: 'Technologie', policy: 'Politik',
      live: 'Aktuell', deepdives: 'Deep Dives', deepDive: 'Deep Dive', about: 'Über uns', home: 'Startseite', menu: 'Menü', close: 'Schließen',
      tagline: 'Unabhängige, zweisprachige Berichterstattung über Klima, Natur und Energiewende. Jeder Artikel nennt seine Quellen.',
      sections: 'Rubriken', aboutHead: 'Über uns', aboutUs: 'Über Ecodemia', standards: 'Redaktionelle Standards',
      corrections: 'Korrekturen', vision: 'Vision', ownership: 'Eigentum und Finanzierung', privacy: 'Datenschutz', terms: 'Nutzungsbedingungen', imprint: 'Impressum', support: 'Unterstützen', supportShort: 'Unterstützen', service: 'Kundenservice', withdraw: 'Vertrag widerrufen',
      minRead: 'Min. Lesezeit', sources: 'Quellen', source: 'Quelle', checked: 'Geprüft', updated: 'Aktualisiert', published: 'Veröffentlicht', guest: 'Gastbeitrag:',
      follow: 'Ecodemia folgen', onNet: 'Ecodemia auf',
      nlHead: 'Newsletter', nlText: 'Die wichtigsten Umweltnachrichten per E-Mail, kostenlos.', nlEmail: 'Ihre E-Mail-Adresse', nlGo: 'Anmelden', nlPrivacy: 'Jederzeit abbestellbar.', nlOk: 'Fast geschafft: Bitte klicken Sie auf den Link in der E-Mail, die wir Ihnen gerade geschickt haben.', nlBad: 'Bitte geben Sie eine gültige E-Mail-Adresse ein.', nlRate: 'Zu viele Versuche. Bitte versuchen Sie es später noch einmal.', nlErr: 'Das hat nicht geklappt. Bitte versuchen Sie es später noch einmal.',
    },
  };
  function t(key) { return (T[lang] && T[lang][key]) || T.en[key] || key; }

  // ─── Helpers ───────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function parseDate(s) {
    if (!s) return null;
    if (s instanceof Date) return s;
    const dm = String(s).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    const d = dm ? new Date(+dm[3], +dm[2] - 1, +dm[1]) : new Date(s);
    return isNaN(d) ? null : d;
  }
  function fmtDate(s, opts) {
    const d = parseDate(s);
    if (!d) return s || '';
    return d.toLocaleDateString(isDE ? 'de-DE' : 'en-GB', opts || { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function loc(a, field) {
    const de = a[field + '_de'];
    return (isDE && de) ? de : (a[field] || '');
  }
  function readTime(a) {
    const n = (isDE && a.read_time_de) ? a.read_time_de : a.read_time;
    return (n || 1) + ' ' + t('minRead');
  }
  function sourceCount(n) { return n ? n + ' ' + (n === 1 ? t('source') : t('sources')) : ''; }
  function articleUrl(a) { return R.articleUrl(a.slug, lang); }

  // Meta line used on cards, lists and the article page
  function metaHTML(a, opts) {
    opts = opts || {};
    const parts = [];
    if (opts.kicker !== false) {} // kicker rendered separately
    if (a.format === 'deep-dive' && opts.format !== false) parts.push('<span class="fmt">' + esc(t('deepDive')) + '</span>');
    if (a.updated) parts.push('<span>' + esc(t('updated')) + ' ' + esc(fmtDate(a.updated)) + '</span>');
    else parts.push('<span>' + esc(fmtDate(a.date)) + '</span>');
    if (opts.time !== false) parts.push('<span>' + esc(readTime(a)) + '</span>');
    if (a.source_count) parts.push('<span class="src">' + esc(sourceCount(a.source_count)) + '</span>');
    return '<div class="meta">' + parts.join('') + '</div>';
  }
  function kickerHTML(a, extra) {
    return '<span class="kicker" data-cat="' + esc(a.category) + '">' + esc(t(a.category)) + (extra ? ' · ' + esc(extra) : '') + '</span>';
  }

  let articlesPromise = null;
  function articles() {
    if (!articlesPromise) {
      articlesPromise = fetch('/content/articles.json', { cache: 'no-cache' })
        .then(r => { if (!r.ok) throw new Error('articles.json ' + r.status); return r.json(); });
    }
    return articlesPromise;
  }

  // Section descriptions and sourced figures live in routes.js (shared with the build)
  const SECTION_INFO = R.SECTION_INFO;
  function sectionInfo(cat) {
    const s = SECTION_INFO[cat]; if (!s) return null;
    return Object.assign({ url: s.url }, s[lang] || s.en);
  }
  function figureHTML(info, cat) {
    return '<div class="fig"' + (cat ? ' data-cat="' + cat + '"' : '') + '>' +
      '<span class="fig-n">' + esc(info.n) + '</span>' +
      '<span class="fig-l">' + esc(info.l) + '</span>' +
      '<a class="fig-s" href="' + esc(info.url) + '" target="_blank" rel="noopener">' + esc(t('source')) + ': ' + esc(info.s) + ' ↗</a>' +
    '</div>';
  }

  // ─── Header ────────────────────────────────────────────────────────────────
  const NAV = SECTIONS.map(s => ({ href: href(s), key: s, cat: s })).concat([
    { href: href('live'), key: 'live' }, { href: href('about'), key: 'about' },
  ]);
  const MENU_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  // Social profiles (also listed as sameAs in the JSON-LD, scripts/build-site.js)
  const ICON = d => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const SOCIAL = [
    { name: 'Instagram', url: 'https://www.instagram.com/ecodemia_org/', svg: ICON('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="0.6" fill="currentColor"/>') },
    { name: 'LinkedIn', url: 'https://www.linkedin.com/company/ecodemia-org', svg: ICON('<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 10.5v6M8 7.6v.1M11.5 16.5v-6M11.5 13c0-1.6 1-2.6 2.4-2.6s2.1 1 2.1 2.6v3.5"/>') },
    { name: 'YouTube', url: 'https://www.youtube.com/channel/UCH3h8rGWFljjFN9h4rlG0hg', svg: ICON('<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10.2 9.4v5.2l4.4-2.6z" fill="currentColor"/>') },
  ];
  const CLOSE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function langToggle() {
    const a = (l, label) => '<a href="' + esc(hereUrl(l)) + '" hreflang="' + l + '" lang="' + l + '"' +
      (l === lang ? ' aria-current="true"' : '') + '>' + label + '</a>';
    return '<div class="lang" role="group" aria-label="' + (isDE ? 'Sprache' : 'Language') + '">' + a('en', 'EN') + '<span>|</span>' + a('de', 'DE') + '</div>';
  }

  // On English pages, offer the German version to readers whose browser prefers German.
  // Nothing is stored and nobody is redirected.
  function prefersGerman() {
    const langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
    for (const l of langs) {
      const p = String(l).toLowerCase().slice(0, 2);
      if (p === 'de') return true;
      if (p === 'en') return false;
    }
    return false;
  }
  function deHint() {
    if (isDE || !here || !prefersGerman()) return '';
    return '<a class="lang-hint" href="' + esc(hereUrl('de')) + '" hreflang="de" lang="de">Auf Deutsch lesen →</a>';
  }

  function renderHeader() {
    const host = document.getElementById('site-header');
    if (!host) return;
    const current = document.body.dataset.cat || document.body.dataset.page || '';
    const today = new Date().toLocaleDateString(isDE ? 'de-DE' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const navLinks = NAV.map(n => {
      const cur = n.key === current ? ' aria-current="page"' : '';
      return n.cat
        ? '<a href="' + n.href + '" data-cat="' + n.cat + '"' + cur + '><i></i>' + esc(t(n.key)) + '</a>'
        : '<a class="nav-plain" href="' + n.href + '"' + cur + '>' + esc(t(n.key)) + '</a>';
    }).join('');
    host.innerHTML =
      '<div class="datebar"><div class="wrap"><span>' + esc(today) + '</span><div class="lang-wrap">' + deHint() + langToggle() + '</div></div></div>' +
      '<header class="masthead"><div class="wrap">' +
        '<a class="logo" href="' + href('home') + '" aria-label="' + (isDE ? 'Ecodemia, Startseite' : 'Ecodemia, home') + '">eco<b>demia</b></a>' +
        '<nav class="nav" aria-label="Sections">' + navLinks + '</nav>' +
        '<a class="nav-support" href="' + href('support') + '"' + (current === 'support' ? ' aria-current="page"' : '') + '>' + esc(t('supportShort')) + '</a>' +
        '<button type="button" class="menu-btn" aria-label="' + esc(t('menu')) + '" aria-expanded="false" aria-controls="eco-drawer">' + MENU_SVG + '</button>' +
      '</div></header>';
    // The masthead must be a direct child of body for position: sticky to span the page
    const mast = host.querySelector('.masthead');
    host.parentNode.insertBefore(host.querySelector('.datebar'), host);
    host.parentNode.insertBefore(mast, host);
    host.remove();
  }

  function renderDrawer() {
    const drawer = document.createElement('div');
    drawer.id = 'eco-drawer';
    drawer.className = 'drawer';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.innerHTML =
      '<div class="drawer-head"><a class="logo" href="' + href('home') + '">eco<b>demia</b></a><button type="button" class="drawer-close" aria-label="' + esc(t('close')) + '">' + CLOSE_SVG + '</button></div>' +
      '<nav aria-label="Sections"><a href="' + href('home') + '"><i style="background:var(--ink)"></i>' + esc(t('home')) + '</a>' +
        NAV.map(n => '<a href="' + n.href + '"' + (n.cat ? ' data-cat="' + n.cat + '"' : '') + '><i' + (n.cat ? '' : ' style="background:var(--rule)"') + '></i>' + esc(t(n.key)) + '</a>').join('') +
      '</nav>' +
      '<a class="nav-support drawer-support" href="' + href('support') + '">' + esc(t('support')) + '</a>' +
      '<div class="drawer-foot"><span>© 2026 Ecodemia</span>' + langToggle() + '</div>';
    const scrim = document.createElement('div');
    scrim.className = 'scrim'; scrim.hidden = true;
    document.body.appendChild(scrim);
    document.body.appendChild(drawer);
    const btn = document.querySelector('.menu-btn');
    const open = () => { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); scrim.hidden = false; btn && btn.setAttribute('aria-expanded', 'true'); };
    const close = () => { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); scrim.hidden = true; btn && btn.setAttribute('aria-expanded', 'false'); };
    btn && btn.addEventListener('click', open);
    drawer.querySelector('.drawer-close').addEventListener('click', close);
    scrim.addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }

  // ─── Footer ────────────────────────────────────────────────────────────────
  function renderFooter() {
    const host = document.getElementById('site-footer');
    if (!host) return;
    const li = (href, label, attr) => '<li><a href="' + href + '"' + (attr || '') + '>' + esc(label) + '</a></li>';
    host.outerHTML =
      '<footer class="site-footer"><div class="wrap">' +
        '<div><a class="logo" href="' + href('home') + '">eco<b>demia</b></a><p>' + esc(t('tagline')) + '</p>' +
          '<ul class="footer-social" aria-label="' + esc(t('follow')) + '">' + SOCIAL.map(s =>
            '<li><a href="' + s.url + '" target="_blank" rel="me noopener" aria-label="' + esc(t('onNet') + ' ' + s.name) + '" title="' + s.name + '">' + s.svg + '</a></li>').join('') + '</ul>' +
          nlFormHTML('nl') + '</div>' +
        '<div><span class="label">' + esc(t('sections')) + '</span><ul>' +
          SECTIONS.map(s => li(href(s), t(s))).join('') + li(href('live'), t('live')) + li(href('deepdives'), t('deepdives')) +
        '</ul></div>' +
        '<div><span class="label">' + esc(t('aboutHead')) + '</span><ul>' +
          li(href('about'), t('aboutUs')) + li(href('vision'), t('vision')) + li(href('about') + '#ownership', t('ownership')) +
          li(href('about') + '#standards', t('standards')) + li(href('about') + '#corrections', t('corrections')) +
          li(href('support'), t('support')) + li(href('service'), t('service')) + li(href('withdraw'), t('withdraw')) +
        '</ul></div>' +
      '</div><div class="footer-base"><div class="wrap"><span>© 2026 Ecodemia</span><ul class="footer-legal">' +
        li(href('imprint'), t('imprint')) + li(href('privacy'), t('privacy')) + li(href('terms'), t('terms')) +
      '</ul>' + langToggle() + '</div></div></footer>';
  }

  // ─── Newsletter ────────────────────────────────────────────────────────────
  // One sign-up form, used in the footer and on the newsletter page (/newsletter).
  // A page asks for the bigger version with <div data-nl-form></div>; its heading
  // already says what it is. The id prefix keeps ids unique.
  function nlFormHTML(id, page) {
    return '<form class="nl' + (page ? ' nl-page' : '') + '" id="' + id + '-form" novalidate>' +
      (page ? '<label class="visually-hidden" for="' + id + '-email">' + esc(t('nlEmail')) + '</label>'
        : '<label class="label" for="' + id + '-email">' + esc(t('nlHead')) + '</label><p class="nl-text">' + esc(t('nlText')) + '</p>') +
      '<div class="nl-row"><input type="email" id="' + id + '-email" autocomplete="email" required placeholder="' + esc(t('nlEmail')) + '"' +
        (page ? '' : ' aria-label="' + esc(t('nlEmail')) + '"') + '>' +
      '<button type="submit">' + esc(t('nlGo')) + '</button></div>' +
      '<input type="text" name="website" class="withdraw-hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<p class="nl-note">' + esc(t('nlPrivacy')) + ' <a href="' + href('privacy') + '#newsletter">' + esc(t('privacy')) + '</a></p>' +
      '<p class="nl-msg" role="status" hidden></p></form>';
  }
  function renderNewsletter() {
    document.querySelectorAll('[data-nl-form]').forEach((host, i) => { host.outerHTML = nlFormHTML('nlp' + (i || ''), true); });
    document.querySelectorAll('form.nl').forEach(newsletterForm);
  }

  // Newsletter sign-up (api/subscribe.js); Brevo sends a confirmation email
  function newsletterForm(form) {
    const input = form.querySelector('input[type="email"]'), btn = form.querySelector('button'), msg = form.querySelector('.nl-msg');
    const say = text => { msg.textContent = text; msg.hidden = false; };
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!input.value.trim() || !input.checkValidity()) { say(t('nlBad')); input.focus(); return; }
      btn.disabled = true;
      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: input.value.trim(), lang, website: form.elements.website.value }),
      }).then(r => {
        btn.disabled = false;
        if (r.status === 200) { say(t('nlOk')); form.querySelector('.nl-row').hidden = true; return; }
        say(t(r.status === 400 ? 'nlBad' : r.status === 429 ? 'nlRate' : 'nlErr'));
      }).catch(() => { btn.disabled = false; say(t('nlErr')); });
    });
  }


  // ─── Public API for page scripts ───────────────────────────────────────────
  window.Eco = {
    lang, isDE, t, esc, fmtDate, parseDate, loc, readTime, sourceCount, articleUrl,
    metaHTML, kickerHTML, articles, sectionInfo, figureHTML, SECTIONS, href, localizeLinks, routes: R,
  };

  function init() {
    renderHeader();
    renderDrawer();
    renderFooter();
    renderNewsletter();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
