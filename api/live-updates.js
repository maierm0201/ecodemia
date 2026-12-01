/**
 * Live Updates aggregator — Vercel serverless function.
 *
 * Pulls recent items from openly licensed environmental news feeds, tags each
 * item with one of the site's categories via keyword matching, and returns
 * them as JSON. The response is cached at Vercel's edge for 1 hour
 * (stale-while-revalidate for a day), so feeds are re-scanned automatically
 * throughout the day without any cron job.
 */

// Only sources whose licence allows reuse on a site with income (checked 30 Nov and 1 Dec 2026):
// The Conversation and Mongabay CC BY-ND 4.0, European Commission CC BY 4.0, EEA reuse with credit,
// Global Voices CC BY; CleanTechnica allows short quotes with a link. We show the
// unchanged headline, the author, the source and a link. `max` keeps one source from filling
// the page; needAuthor drops items whose byline cannot be read; institution
// feeds have no personal bylines.
const FEEDS = [
  { source: 'The Conversation',    max: 18, url: 'https://theconversation.com/europe/topics/climate-change-27/articles.atom' },
  { source: 'The Conversation',    max: 18, url: 'https://theconversation.com/global/environment/articles.atom' },
  { source: 'Mongabay',            max: 14, url: 'https://news.mongabay.com/feed/', needAuthor: true },
  { source: 'European Commission', max: 8, institution: true,  url: 'https://climate.ec.europa.eu/node/2/rss_en' },
  { source: 'European Environment Agency', max: 8, institution: true, url: 'https://www.eea.europa.eu/en/newsroom/rss-feeds/eeas-press-releases-rss/rss.xml' },
  { source: 'Global Voices',       max: 8,  url: 'https://globalvoices.org/-/topics/environment/feed/' },
  { source: 'CleanTechnica',       max: 10, url: 'https://cleantechnica.com/feed/', onlyTagged: true },
];
const MAX_AGE_DAYS = 45;

// First matching category wins; unmatched items stay uncategorised (shown under "All").
// Matched with word boundaries so e.g. "gas" never matches "gastropods".
const CATEGORY_PATTERNS = {
  policy:   /\b(policy|law|laws|regulations?|government|court|ruling|ministers?|senate|parliament|election|treaty|agreement|ban|bans|legislation|cop\d{2}|summit|epa|lawsuit)\b/,
  energy:   /\b(energy|solar|wind (power|farms?|turbines?)|renewables?|batter(y|ies)|grid|nuclear|hydrogen|oil|gas|coal|electric vehicles?|evs?|power plants?|electricity|fossil fuels?)\b/,
  wildlife: /\b(wildlife|species|animals?|birds?|whales?|conservation|biodiversity|habitats?|extinct(ion)?|fish|bears?|wol(f|ves)|insects?|coral|elephants?|tigers?|rhinos?|poach(ing|ers)?|reefs?|forests?|deforestation)\b/,
  tech:     /\b(technology|ai|artificial intelligence|startups?|innovation|robots?|satellites?|carbon capture|geoengineering|lab-grown|breakthrough|scientists develop)\b/,
  living:   /\b(food|diets?|housing|city|cities|urban|gardens?|fashion|recycling|waste|plastics?|consumers?|households?|lifestyle|health)\b/,
  climate:  /\b(climate|warming|carbon|emissions?|co2|heat ?waves?|droughts?|floods?|wildfires?|ipcc|methane|greenhouse|temperatures?|sea levels?|ice sheets?|glaciers?|el niño|la niña|weather)\b/,
};

function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&')
    .trim();
}

function stripHtml(s) {
  return decodeEntities(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? m[1] : '';
}

// Atom: <link rel="alternate" href="…"/>
function atomLink(xml) {
  const links = xml.match(/<link\b[^>]*>/gi) || [];
  const l = links.find(x => /rel=["']alternate["']/i.test(x)) || links.find(x => !/\brel=/i.test(x));
  const m = l && l.match(/\bhref=["']([^"']+)["']/i);
  return m ? m[1] : '';
}

// Byline from the feed: "A", "A, B", "A, B and C"; more names become "A, B, C et al."
// Returns '' if there is none, null if it is unreadable (names run together without a
// separator, as in "Jane DoeJohn Roe": better left out than misspelled).
function byline(item, source) {
  let names = (item.match(/<author[\s>][\s\S]*?<\/author>/gi) || [])
    .map(a => stripHtml(tag(a, 'name'))).filter(Boolean)
    .map(n => n.split(',')[0].trim()); // Atom: "Name, title, institution"
  if (!names.length) {
    const creator = stripHtml(tag(item, 'dc:creator'));
    names = creator ? [creator] : [];
  }
  names = [...new Set(names)].filter(n => n.toLowerCase().replace(/\.com$/, '') !== source.toLowerCase());
  if (names.some(n => /\p{Ll}\p{Lu}/u.test(n.replace(/\b(Mc|Mac|De|Di|Du|La|Le|Van|Fitz)(?=\p{Lu})/gu, '')) || /\p{Lu}{2}\p{Ll}/u.test(n) || n.length > 80)) return null;
  if (names.length > 3) return names.slice(0, 3).join(', ') + ' et al.';
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : (names[0] || '');
}

function categorize(text) {
  const t = text.toLowerCase();
  for (const [cat, pattern] of Object.entries(CATEGORY_PATTERNS)) {
    if (pattern.test(t)) return cat;
  }
  return '';
}

async function fetchFeed(feed) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Ecodemia-LiveUpdates/1.0 (+https://www.ecodemia.org)' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || []; // RSS and Atom
    return items.slice(0, 30).map(item => {
      const title   = stripHtml(tag(item, 'title'));
      const link    = decodeEntities(tag(item, 'link')) || decodeEntities(atomLink(item)) || decodeEntities(tag(item, 'guid'));
      const desc    = stripHtml(tag(item, 'description') || tag(item, 'summary')).slice(0, 240);
      const pubDate = tag(item, 'pubDate') || tag(item, 'dc:date') || tag(item, 'published') || tag(item, 'updated');
      const date    = new Date(pubDate);
      return {
        title,
        link,
        source: feed.source,
        author: feed.institution ? '' : byline(item, feed.source),
        date: isNaN(date) ? null : date.toISOString(),
        category: categorize(title + ' ' + desc),
      };
    }).filter(i => i.title && /^https?:\/\//i.test(i.link) && (!feed.onlyTagged || i.category) // onlyTagged: skip product news
      && (!feed.needAuthor || i.author !== null)).map(i => Object.assign(i, { author: i.author || '' }));
  } catch {
    return []; // one dead feed must not break the endpoint
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  const results = await Promise.allSettled(FEEDS.map(fetchFeed));
  const seen = new Set(), perSource = {};
  const items = results
    .flatMap(r => (r.status === 'fulfilled' ? r.value : []))
    .filter(i => i.date && new Date(i.date) <= Date.now() + 3600e3 && Date.now() - new Date(i.date) < MAX_AGE_DAYS * 86400e3)
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    // one entry per article, and at most `max` per source
    .filter(i => !seen.has(i.link) && seen.add(i.link))
    .filter(i => (perSource[i.source] = (perSource[i.source] || 0) + 1) <= FEEDS.find(f => f.source === i.source).max)
    .slice(0, 66);

  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.status(200).json({ updated: new Date().toISOString(), count: items.length, items });
};
