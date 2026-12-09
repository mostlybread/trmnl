// Household reminders shown on the screens at set times, such as getting the milk
// in on delivery mornings. Each one is "Days hours Words", several split by ";":
//   REMINDERS = "Mon,Wed,Fri 06-12 Get the milk in"
// Hours are local (TIME_ZONE), from the first hour up to but not including the
// second. REMINDERS=off shows none.

export const DEFAULT_REMINDERS = 'Mon,Wed,Fri 06-12 Get the milk in';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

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

// The reminders due now, as their words.
export function remindersNow(env, date = new Date()) {
  const setting = env.REMINDERS ?? DEFAULT_REMINDERS;
  if (String(setting).trim().toLowerCase() === 'off') return [];
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: env.TIME_ZONE || 'Europe/London', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(date).map((p) => [p.type, p.value]),
  );
  const day = DAYS.indexOf(parts.weekday.toLowerCase());
  const hour = Number(parts.hour);
  return parseReminders(setting)
    .filter((r) => r.days.includes(day) && hour >= r.from && hour < r.until)
    .map((r) => r.text);
}
