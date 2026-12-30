const test = require('node:test');
const assert = require('node:assert');
const { distraction, nudgeText, briefing, dayKey } = require('../src/main/buddy');

const at = (h, m = 0, d = 4) => new Date(2026, 11, d, h, m).getTime();

test('spots distracting apps and sites, not work', () => {
  assert.equal(distraction({ app: 'WhatsApp', title: 'Chats' }), 'WhatsApp');
  assert.equal(distraction({ app: 'Google Chrome', title: 'lofi beats to study to - YouTube' }), 'YouTube');
  assert.equal(distraction({ app: 'Safari', title: 'r/cscareerquestions - Reddit' }), 'Reddit');
  assert.equal(distraction({ app: 'Google Chrome', title: 'Home / X' }), 'X');
  assert.equal(distraction({ app: 'Google Chrome', title: 'Lab 7: CS 5010 - Canvas' }), null);
  assert.equal(distraction({ app: 'Code', title: 'main.js - desk-bit' }), null);
  assert.equal(distraction({ app: 'Google Chrome', title: 'Xcode documentation' }), null);
});

test('nudges rotate and never say zero minutes', () => {
  assert.equal(nudgeText('YouTube', 12, 0), "YouTube? We're focusing. 12 min to go!");
  assert.notEqual(nudgeText('YouTube', 12, 0), nudgeText('YouTube', 12, 1));
  assert.match(nudgeText('YouTube', 0, 0), /1 min/);
});

test('the briefing lists today and what is due soon, from real data only', () => {
  const now = at(8, 30);
  const b = briefing({
    feeds: [{ name: 'Canvas' }],
    upcoming: [
      { kind: 'event', title: 'CS 5200 Database Management Systems', start: at(11, 45), end: at(13, 25) },
      { kind: 'event', title: 'CS 5010', start: at(16), end: at(17, 40) },
      { kind: 'event', title: 'Next week thing', start: at(10, 0, 9), end: at(11, 0, 9) },
      { kind: 'due', title: 'Lab 7 (CS 5010)', start: at(23, 59, 5), end: at(23, 59, 5) },
    ],
  }, now);
  assert.equal(b.label, 'Good morning');
  assert.equal(b.text, 'Today: CS 5200 Database Manage… at 11:45 AM, CS 5010 at 4 PM. Due: Lab 7 (CS 5010) tomorrow.');
});

test('a free day is only claimed when the calendars loaded', () => {
  const now = at(9);
  assert.deepEqual(briefing({ feeds: [{ name: 'Canvas' }] }, now), { label: 'Good morning', text: 'Nothing on the calendar today. Enjoy!' });
  assert.equal(briefing({ feeds: [{ name: 'Canvas', error: 'HTTP 401' }] }, now), null);
  assert.equal(briefing({ feeds: [] }, now), null);
});

test('reminders fill in when the calendar is quiet', () => {
  const b = briefing({ reminders: [{ text: 'Call home', at: at(20) }] }, at(13));
  assert.deepEqual(b, { label: 'Good afternoon', text: 'Reminder: Call home at 8 PM.' });
});

test('one briefing per calendar day', () => {
  assert.equal(dayKey(at(6)), dayKey(at(23)));
  assert.notEqual(dayKey(at(23)), dayKey(at(1, 0, 5)));
});

test('countdowns count whole calendar days', () => {
  const { daysUntil, countdownText } = require('../src/main/buddy');
  const now = new Date(2026, 11, 5, 23, 30).getTime();
  assert.equal(daysUntil('2026-12-14', now), 9);
  assert.equal(countdownText({ name: 'Finals', date: '2026-12-14' }, now), 'Finals in 9 days');
  assert.equal(countdownText({ name: 'Trip', date: '2026-12-06' }, now), 'Trip is tomorrow');
  assert.equal(countdownText({ name: 'Demo', date: '2026-12-05' }, now), 'Demo is today');
});

test('the briefing mentions a countdown within a week', () => {
  const b = briefing({ feeds: [{ name: 'Canvas' }], countdowns: [{ name: 'Finals', date: '2026-12-08' }] }, at(9));
  assert.deepEqual(b, { label: 'Good morning', text: 'Finals in 4 days.' });
  assert.equal(briefing({ countdowns: [{ name: 'Trip', date: '2027-01-20' }] }, at(9)), null);
});
