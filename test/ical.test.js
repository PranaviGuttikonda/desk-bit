const test = require('node:test');
const assert = require('node:assert');
const { parseEvents, expand, zonedToUtc } = require('../src/main/ical');

const wrap = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`;

test('reads a Canvas assignment due in UTC', () => {
  const ics = wrap([
    'BEGIN:VEVENT',
    'UID:event-assignment-123',
    'DTSTART:20261205T045900Z',
    'DTEND:20261205T045900Z',
    'SUMMARY:Lab 7 [CS 5010]',
    'URL;VALUE=URI:https://northeastern.instructure.com/courses/1/assignments/123',
    'END:VEVENT',
  ].join('\r\n'));
  const [ev] = parseEvents(ics);
  assert.equal(ev.title, 'Lab 7 [CS 5010]');
  assert.equal(ev.start, Date.UTC(2026, 11, 5, 4, 59));
  assert.equal(ev.allDay, false);
  assert.match(ev.url, /assignments\/123$/);
});

test('unfolds long lines and unescapes text', () => {
  const ics = wrap('BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261205T150000Z\r\nSUMMARY:Office hours\\, room 1\r\n  and 2\r\nEND:VEVENT');
  assert.equal(parseEvents(ics)[0].title, 'Office hours, room 1 and 2');
});

test('converts a TZID time to the right instant', () => {
  // 10:00 in New York in December is 15:00 UTC; in September it is 14:00 UTC.
  assert.equal(zonedToUtc(2026, 11, 3, 10, 0, 0, 'America/New_York'), Date.UTC(2026, 11, 3, 15));
  assert.equal(zonedToUtc(2026, 8, 9, 10, 0, 0, 'America/New_York'), Date.UTC(2026, 8, 9, 14));
});

test('all-day events start at local midnight', () => {
  const [ev] = parseEvents(wrap('BEGIN:VEVENT\r\nUID:b\r\nDTSTART;VALUE=DATE:20261210\r\nSUMMARY:Exam day\r\nEND:VEVENT'));
  assert.equal(ev.allDay, true);
  assert.equal(ev.start, new Date(2026, 11, 10).getTime());
});

test('expands a weekly class on Monday and Wednesday with an exception', () => {
  const start = new Date(2026, 8, 7, 11, 45); // Monday 7 Sep 2026, 11:45
  const p = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  const skipped = new Date(2026, 8, 9, 11, 45);
  const ics = wrap([
    'BEGIN:VEVENT',
    'UID:cs5200',
    `DTSTART:${local(start)}`,
    `DTEND:${local(new Date(start.getTime() + 65 * 60000))}`,
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T000000Z',
    `EXDATE:${local(skipped)}`,
    'SUMMARY:CS 5200',
    'END:VEVENT',
  ].join('\r\n'));
  const list = expand(parseEvents(ics), start.getTime(), new Date(2026, 8, 21).getTime());
  const days = list.map((e) => new Date(e.start).getDate());
  assert.deepEqual(days, [7, 14, 16]);
  assert.equal(new Date(list[0].start).getHours(), 11);
  assert.equal(list[0].end - list[0].start, 65 * 60000);
});

test('a cancelled occurrence is dropped and a moved one replaces it', () => {
  const ics = wrap([
    'BEGIN:VEVENT', 'UID:x', 'DTSTART:20261201T150000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:Standup', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:x', 'RECURRENCE-ID:20261202T150000Z', 'DTSTART:20261202T170000Z', 'SUMMARY:Standup (moved)', 'END:VEVENT',
  ].join('\r\n'));
  const list = expand(parseEvents(ics), Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 5));
  assert.deepEqual(list.map((e) => e.title), ['Standup', 'Standup (moved)', 'Standup']);
  assert.equal(list[1].start, Date.UTC(2026, 11, 2, 17));
});
