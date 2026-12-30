/**
 * Small pieces of Bit's day: the morning briefing and the focus buddy.
 * Pure functions, so they are easy to test.
 */

const DAY = 24 * 60 * 60 * 1000;

// Apps that are distracting on their own, whatever they show.
const DISTRACTING_APPS = ['Messages', 'WhatsApp', 'Discord', 'Telegram', 'Instagram', 'TikTok', 'Netflix', 'Prime Video', 'Steam', 'Snapchat'];
// Sites that are distracting in a browser, matched against the window title.
const DISTRACTING_SITES = [
  ['YouTube', /youtube/i],
  ['Instagram', /instagram/i],
  ['TikTok', /tiktok/i],
  ['Netflix', /netflix/i],
  ['Reddit', /reddit/i],
  ['X', /\/ X\b|on X:|twitter/],
  ['Facebook', /facebook/i],
  ['Twitch', /twitch/i],
  ['Prime Video', /prime video/i],
  ['Hulu', /hulu/i],
];
const BROWSERS = ['Google Chrome', 'Safari', 'Arc', 'Firefox', 'Microsoft Edge', 'Brave Browser', 'Opera', 'Dia'];

/**
 * Given: the front app and its front window's title.
 * Approach: some apps are distractions by themselves; in a browser, look for
 * a known site name in the title (browsers put the page title there).
 * Returns the distraction's name, or null.
 */
function distraction({ app, title = '' }) {
  if (DISTRACTING_APPS.includes(app)) return app;
  if (!BROWSERS.includes(app)) return null;
  const hit = DISTRACTING_SITES.find(([, pattern]) => pattern.test(title));
  return hit ? hit[0] : null;
}

const NUDGES = [
  (what, mins) => `${what}? We're focusing. ${mins} min to go!`,
  (what, mins) => `Hey, ${what} can wait ${mins} more minutes.`,
  (_what, mins) => `Eyes on the work. Just ${mins} min left!`,
  (what) => `Caught you on ${what}. Back to it?`,
];

/** Given: the distraction and minutes left. Approach: rotate a few short lines so it doesn't nag the same way. */
function nudgeText(what, minutesLeft, turn = 0) {
  return NUDGES[turn % NUDGES.length](what, Math.max(1, minutesLeft));
}

function shortTime(t) {
  const d = new Date(t);
  const s = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.getMinutes() === 0 ? s.replace(':00', '') : s;
}

function shortTitle(title, max = 24) {
  return title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title;
}

function startOfDay(t) {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Given: Bit's data and now.
 * Approach: one short message built only from real data: what's left on
 * today's calendar, what's due in the next two days, and today's reminders.
 * It has to fit Bit's small speech bubble, so it lists at most two of each.
 * Returns { label, text }, or null when there is nothing worth saying.
 */
function briefing({ upcoming = [], reminders = [], feeds = [], countdowns = [] }, now = Date.now()) {
  const today = startOfDay(now);
  const tomorrow = today + DAY;
  const hour = new Date(now).getHours();
  const label = hour < 12 ? 'Good morning' : 'Good afternoon';
  const parts = [];

  const events = upcoming.filter((i) => i.kind !== 'due' && !i.allDay && i.end > now && i.start < tomorrow);
  if (events.length) {
    const shown = events.slice(0, 2).map((e) => `${shortTitle(e.title)} at ${shortTime(e.start)}`);
    parts.push(`Today: ${shown.join(', ')}${events.length > 2 ? ` +${events.length - 2} more` : ''}.`);
  }

  const due = upcoming.filter((i) => i.kind === 'due' && i.start > now && i.start < tomorrow + DAY);
  if (due.length) {
    const shown = due.slice(0, 2).map((d) => `${shortTitle(d.title)} ${d.start < tomorrow ? `at ${shortTime(d.start)}` : 'tomorrow'}`);
    parts.push(`Due: ${shown.join(', ')}${due.length > 2 ? ` +${due.length - 2} more` : ''}.`);
  }

  const rems = reminders.filter((r) => { const t = r.snooze || r.at; return t > now && t < tomorrow; });
  if (rems.length && parts.length < 2) {
    parts.push(`Reminder: ${shortTitle(rems[0].text)} at ${shortTime(rems[0].snooze || rems[0].at)}${rems.length > 1 ? ` +${rems.length - 1}` : ''}.`);
  }

  // The nearest countdown, once it's within a week.
  const soon = countdowns.find((c) => daysUntil(c.date, now) >= 0 && daysUntil(c.date, now) <= 7);
  if (soon) parts.push(`${countdownText(soon, now)}.`);

  if (!parts.length) {
    // Only claim a free day when there is a working calendar to back it up.
    if (feeds.length && feeds.every((f) => !f.error)) return { label, text: 'Nothing on the calendar today. Enjoy!' };
    return null;
  }
  return { label, text: parts.join(' ') };
}

/**
 * Given: a countdown's date as YYYY-MM-DD and now.
 * Approach: whole calendar days between today and that date, in local time.
 */
function daysUntil(date, now = Date.now()) {
  const [y, m, d] = String(date).split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - startOfDay(now)) / DAY);
}

/** "Finals is today", "Finals is tomorrow", "Finals in 9 days". */
function countdownText({ name, date }, now = Date.now()) {
  const days = daysUntil(date, now);
  if (days <= 0) return `${name} is today`;
  if (days === 1) return `${name} is tomorrow`;
  return `${name} in ${days} days`;
}

/** Local date key, so the briefing happens once per calendar day. */
function dayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

module.exports = { distraction, nudgeText, briefing, dayKey, daysUntil, countdownText, DISTRACTING_APPS };
