// Household reminders shown on the screens at set times, such as getting the milk
// in on delivery mornings. Each one is "Days hours Words", several split by ";":
//   REMINDERS = "Mon,Wed,Fri 06-12 Get the milk in; Thu 17-24 [Green|Blue from 2026-12-10] bin out"
// Hours are local (TIME_ZONE), from the first hour up to but not including the
// second. [A|B from DATE] takes turns week by week: A in the week of DATE, B the
// next, and so on. The icon comes from the words: milk; blue or recycling (bin
// with arrows); green, landfill or other bins (solid bin).
// REMINDERS=off shows none.

export const DEFAULT_REMINDERS =
  'Mon,Wed,Fri 06-12 Get the milk in; Thu 17-24 [Green|Blue from 2026-12-10] bin out';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEK = 7 * 86400000;

export function parseReminders(text) {
  const list = [];
  for (const part of String(text).split(';')) {
    const m = part.trim().match(/^([a-z,\s]+?)\s+(\d{1,2})(?::00)?\s*-\s*(\d{1,2})(?::00)?\s+(.+)$/i);
    if (!m) continue;
    const days = m[1].split(',').map((d) => DAYS.indexOf(d.trim().slice(0, 3).toLowerCase())).filter((d) => d >= 0);
    if (days.length) list.push({ days, from: Number(m[2]), until: Number(m[3]), text: m[4].trim() });
  }
  return list;
}

// "[Landfill|Recycling from 2026-12-10]" -> the choice for the week of `today` (a UTC
// midnight standing for the local date). Weeks start on Monday.
function rotate(text, today) {
  return text.replace(/\[([^\]|]+(?:\|[^\]|]+)+?)\s+from\s+(\d{4}-\d{2}-\d{2})\]/i, (_, options, start) => {
    const choices = options.split('|').map((s) => s.trim());
    const monday = (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000;
    const weeks = Math.round((monday(today) - monday(Date.parse(start))) / WEEK);
    return choices[((weeks % choices.length) + choices.length) % choices.length];
  });
}

export function reminderIcon(text) {
  const t = text.toLowerCase();
  if (t.includes('milk')) return 'milk';
  if (t.includes('recycl') || t.includes('blue')) return 'recycling';
  if (t.includes('landfill') || t.includes('rubbish') || t.includes('bin')) return 'landfill';
  return '';
}

// How many looks a reminder takes turns with, one per day, so it doesn't fade into
// the background. The screens style them as .reminder--1 to .reminder--5.
// REMINDER_LOOK=1..5 keeps one look every day.
export const LOOKS = 5;

// The reminders due now, as { text, icon, look }.
export function remindersNow(env, date = new Date()) {
  const setting = env.REMINDERS ?? DEFAULT_REMINDERS;
  if (String(setting).trim().toLowerCase() === 'off') return [];
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: env.TIME_ZONE || 'Europe/London', weekday: 'short', hour: 'numeric', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  const day = DAYS.indexOf(parts.weekday.toLowerCase());
  const hour = Number(parts.hour);
  const today = Date.UTC(parts.year, parts.month - 1, parts.day);
  return parseReminders(setting)
    .filter((r) => r.days.includes(day) && hour >= r.from && hour < r.until)
    .map((r) => {
      const text = rotate(r.text, today);
      return { text, icon: reminderIcon(text), look: Number(env.REMINDER_LOOK) || (Math.round(today / 86400000) % LOOKS) + 1 };
    });
}
