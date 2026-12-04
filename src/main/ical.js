/**
 * Minimal iCalendar (.ics) reader for calendar feeds such as Canvas, Google
 * Calendar, Outlook and iCloud.
 *
 * Given: the text of an .ics file.
 * Approach: unfold continued lines, read each VEVENT into a plain object, then
 * expand repeating events (DAILY and WEEKLY rules, which cover class schedules)
 * into single occurrences inside a time window.
 */

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Splits the file into logical lines (RFC 5545 folds long lines with a leading space). */
function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

/** Undoes iCalendar text escaping. */
function unescape(value) {
  return value.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
}

/**
 * Given: a wall-clock time in an IANA time zone.
 * Approach: guess it as UTC, then correct by the zone's offset at that moment
 * (twice, so times next to a daylight saving change land right).
 */
function zonedToUtc(y, mo, d, h, mi, s, zone) {
  const guess = Date.UTC(y, mo, d, h, mi, s);
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    const offsetAt = (t) => {
      const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
    };
    let t = guess - offsetAt(guess);
    t = guess - offsetAt(t);
    return t;
  } catch {
    return new Date(y, mo, d, h, mi, s).getTime();
  }
}

/**
 * Given: a DTSTART-style value and its parameters.
 * Approach: date-only values are all-day (local midnight); a trailing Z is UTC;
 * a TZID is converted from that zone; anything else is local time.
 */
function parseDate(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined) return { time: new Date(+y, +mo - 1, +d).getTime(), allDay: true };
  if (z) return { time: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
  if (params.TZID) return { time: zonedToUtc(+y, +mo - 1, +d, +h, +mi, +s, params.TZID), allDay: false };
  return { time: new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime(), allDay: false };
}

/** Splits "NAME;PARAM=x;PARAM2=y:value" into its parts. */
function parseLine(line) {
  const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (colon < 0) return null;
  const [name, ...rest] = line.slice(0, colon).split(';');
  const params = {};
  for (const p of rest) {
    const [k, v = ''] = p.split('=');
    params[k.toUpperCase()] = v.replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

/**
 * Given: the text of an .ics file.
 * Approach: collect the fields Bit uses from every VEVENT.
 * Returns [{ uid, title, location, start, end, allDay, rrule, exdates, recurrenceId }].
 */
function parseEvents(text) {
  const events = [];
  let ev = null;
  for (const raw of unfold(text)) {
    const line = parseLine(raw);
    if (!line) continue;
    if (line.name === 'BEGIN' && line.value === 'VEVENT') { ev = { exdates: [] }; continue; }
    if (line.name === 'END' && line.value === 'VEVENT') {
      if (ev && ev.start != null) {
        if (ev.end == null) ev.end = ev.allDay ? ev.start + DAY : ev.start;
        events.push(ev);
      }
      ev = null;
      continue;
    }
    if (!ev) continue;
    switch (line.name) {
      case 'UID': ev.uid = line.value.trim(); break;
      case 'SUMMARY': ev.title = unescape(line.value); break;
      case 'LOCATION': ev.location = unescape(line.value); break;
      case 'URL': ev.url = line.value.trim(); break;
      case 'STATUS': ev.status = line.value.trim().toUpperCase(); break;
      case 'DTSTART': {
        const d = parseDate(line.value, line.params);
        if (d) { ev.start = d.time; ev.allDay = d.allDay; }
        break;
      }
      case 'DTEND': {
        const d = parseDate(line.value, line.params);
        if (d) ev.end = d.time;
        break;
      }
      case 'RRULE': ev.rrule = Object.fromEntries(line.value.split(';').map((p) => p.split('='))); break;
      case 'EXDATE':
        for (const v of line.value.split(',')) {
          const d = parseDate(v, line.params);
          if (d) ev.exdates.push(d.time);
        }
        break;
      case 'RECURRENCE-ID': {
        const d = parseDate(line.value, line.params);
        if (d) ev.recurrenceId = d.time;
        break;
      }
      default:
    }
  }
  return events;
}

/**
 * Given: parsed events and a window [from, to].
 * Approach: single events pass through; DAILY and WEEKLY rules are stepped day
 * by day (honoring INTERVAL, BYDAY, COUNT, UNTIL and EXDATE); a moved or
 * cancelled single occurrence (RECURRENCE-ID) replaces the one it overrides.
 * Returns occurrences sorted by start.
 */
function expand(events, from, to) {
  const overrides = new Map();
  for (const ev of events) {
    if (ev.recurrenceId != null) overrides.set(`${ev.uid}@${ev.recurrenceId}`, ev);
  }
  const out = [];
  const push = (ev, start) => {
    if (ev.status === 'CANCELLED') return;
    const length = ev.end - ev.start;
    if (start + length >= from && start <= to) out.push({ ...ev, start, end: start + length });
  };

  for (const ev of events) {
    if (ev.recurrenceId != null) { push(ev, ev.start); continue; }
    const rule = ev.rrule;
    if (!rule || !['DAILY', 'WEEKLY'].includes(rule.FREQ)) { push(ev, ev.start); continue; }

    const interval = Math.max(1, Number(rule.INTERVAL) || 1);
    const until = rule.UNTIL ? parseDate(rule.UNTIL).time : Infinity;
    const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
    const first = new Date(ev.start);
    const days = rule.BYDAY
      ? rule.BYDAY.split(',').map((d) => WEEKDAYS.indexOf(d.slice(-2))).filter((d) => d >= 0)
      : [first.getDay()];
    const weekStart = new Date(first.getFullYear(), first.getMonth(), first.getDate() - first.getDay());
    const skip = new Set(ev.exdates);

    let made = 0;
    for (let i = 0; i < 3660; i++) {
      // Step by calendar day in local time, keeping the original clock time.
      const t = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i,
        first.getHours(), first.getMinutes(), first.getSeconds()).getTime();
      if (t > until || t > to || made >= count) break;
      const day = new Date(t);
      let hit;
      if (rule.FREQ === 'DAILY') {
        hit = i % interval === 0;
      } else {
        const week = Math.floor((new Date(day.getFullYear(), day.getMonth(), day.getDate()) - weekStart) / (7 * DAY) + 1e-9);
        hit = days.includes(day.getDay()) && week % interval === 0;
      }
      if (!hit) continue;
      made++;
      if (skip.has(t)) continue;
      if (overrides.has(`${ev.uid}@${t}`)) continue;
      push(ev, t);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

module.exports = { parseEvents, expand, parseDate, zonedToUtc };
