// Met Office severe weather warnings, from the region's RSS feed.
//
// An item's description reads like
//   "Yellow warning of wind affecting London & South East England: Greater London, Kent
//    valid from 0600 Sat 05 Dec to 2100 Sat 05 Dec"
// with the times in UTC. We keep warnings that cover WARNINGS_AREA (default
// Greater London) and haven't ended, and word their times for the screen.
//
// Env: WARNINGS_REGION (feed region code, default "se" = London & South East),
//      WARNINGS_AREA (comma-separated area names to match, default "Greater London"),
//      WARNINGS=off to switch it off.

const FEED = 'https://weather.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};

// "0600 Sat 05 Dec" (UTC, no year) -> Date, taking the year that puts it nearest to now.
export function parseWhen(text, now = new Date()) {
  const m = text.match(/(\d{2})(\d{2})\s+\w{3}\s+(\d{1,2})\s+(\w{3})/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[4].toLowerCase());
  if (month < 0) return null;
  const y = now.getUTCFullYear();
  const options = [y - 1, y, y + 1].map((year) => Date.UTC(year, month, +m[3], +m[1], +m[2]));
  return new Date(options.reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a)));
}

export function parseFeed(xml, { areas = ['Greater London'], now = new Date() } = {}) {
  const wanted = areas.map((a) => a.trim().toLowerCase()).filter(Boolean);
  const out = [];
  for (const [, item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const title = tag(item, 'title');
    const text = tag(item, 'description') || title;
    const head = text.match(/^\s*(yellow|amber|red)\s+warning\s+of\s+(.+?)\s+affecting\s+([^:]+?)(?::\s*(.*?))?\s*(?:valid from|$)/i)
      || title.match(/^\s*(yellow|amber|red)\s+warning\s+of\s+(.+?)\s+affecting\s+(.+)$/i);
    if (!head) continue;
    // Only warnings that name one of our areas. If the item lists no areas at all, keep it.
    const listed = head[4] ? head[4].toLowerCase() : '';
    if (listed && wanted.length && !wanted.some((a) => listed.includes(a))) continue;
    const valid = text.match(/valid from\s+(.+?)\s+to\s+(.+?)\s*$/i);
    const starts = valid ? parseWhen(valid[1], now) : null;
    const ends = valid ? parseWhen(valid[2], now) : null;
    if (ends && ends <= now) continue;
    out.push({
      level: head[1][0].toUpperCase() + head[1].slice(1).toLowerCase(),
      kind: head[2].toLowerCase().replace(/,\s*([^,]+)$/, ' and $1').replace(/^./, (c) => c.toUpperCase()),
      starts: starts?.toISOString() || null,
      ends: ends?.toISOString() || null,
      link: tag(item, 'link'),
    });
  }
  // Most severe first, then soonest.
  const rank = { Red: 0, Amber: 1, Yellow: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || String(a.starts).localeCompare(String(b.starts)));
}

// "6am", "9:30pm", "midnight", "midday" in the given zone, with the day name when it isn't today.
function clock(date, timeZone, now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', weekday: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  const h = +p.hour, min = p.minute;
  let t;
  if (h === 0 && min === '00') t = 'midnight';
  else if (h === 12 && min === '00') t = 'midday';
  else t = `${h % 12 || 12}${min === '00' ? '' : ':' + min}${h < 12 ? 'am' : 'pm'}`;
  return { t, day: p.weekday, date: p.day };
}

// Words for when the warning applies, e.g. "Now until 9pm", "Sat 6am to 9pm", "Now until Sun 6am".
export function when(w, timeZone = 'Europe/London', now = new Date()) {
  const today = clock(now, timeZone, now);
  const s = w.starts ? clock(new Date(w.starts), timeZone, now) : null;
  const e = w.ends ? clock(new Date(w.ends), timeZone, now) : null;
  const dayOf = (c) => (c.date === today.date ? '' : c.day + ' ');
  // Midnight belongs to the day before ("until midnight", not "until Sun midnight").
  const endDay = e && e.t === 'midnight' ? clock(new Date(Date.parse(w.ends) - 60000), timeZone, now) : e;
  if (!s || Date.parse(w.starts) <= now) {
    return e ? `Now until ${dayOf(endDay)}${e.t}` : 'In force now';
  }
  const from = `${s.date === today.date ? 'Today ' : s.day + ' '}${s.t}`;
  if (!e) return `From ${from}`;
  return `${from} to ${endDay.date === s.date ? '' : endDay.day + ' '}${e.t}`;
}

export async function fetchWarnings(env, now = new Date()) {
  if (String(env.WARNINGS || '').toLowerCase() === 'off') return [];
  const region = env.WARNINGS_REGION || 'se';
  const areas = String(env.WARNINGS_AREA || 'Greater London').split(',');
  const timeZone = env.TIME_ZONE || 'Europe/London';
  try {
    const res = await fetch(FEED + region, {
      headers: { accept: 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) { console.log(`${res.status} from Met Office warnings`); return []; }
    return parseFeed(await res.text(), { areas, now }).map((w) => ({ ...w, when: when(w, timeZone, now) }));
  } catch (e) {
    console.log(`failed Met Office warnings: ${e}`);
    return [];
  }
}
