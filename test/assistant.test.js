const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Assistant, describeSchedule } = require('../src/main/assistant');

const FAKE = path.join(__dirname, '..', 'native', 'fake-bit-ai.js');
// Copies of the repo don't always keep the executable bit, so set it here.
require('fs').chmodSync(FAKE, 0o755);
const HOUR = 3600e3;

function waitFor(emitter, event, check = () => true) {
  return new Promise((resolve) => {
    const on = (msg) => { if (check(msg)) { emitter.off(event, on); resolve(msg); } };
    emitter.on(event, on);
  });
}

test('describes the schedule in a few short lines', () => {
  const now = new Date(2026, 11, 3, 10, 0).getTime();
  const text = describeSchedule({
    reminders: [{ text: 'Call home', at: now + 5 * HOUR, repeat: 'once' }],
    upcoming: [
      { kind: 'event', title: 'CS 5200', start: now + HOUR, end: now + 2 * HOUR, location: 'Snell 108' },
      { kind: 'due', title: 'Lab 7', start: now + 30 * HOUR, end: now + 30 * HOUR },
      { kind: 'event', title: 'Already over', start: now - 3 * HOUR, end: now - 2 * HOUR },
    ],
    github: { status: 'on', login: 'PranaviGuttikonda' },
  }, now);
  assert.match(text, /^Now: Thursday, Dec 3, /);
  assert.match(text, /- Event: CS 5200, Thursday, Dec 3 11:00 AM, Snell 108/);
  assert.match(text, /- Due: Lab 7, due Friday, Dec 4 4:00 PM/);
  assert.doesNotMatch(text, /Already over/);
  assert.match(text, /- Call home, Thursday, Dec 3 3:00 PM/);
  assert.match(text, /GitHub: connected as PranaviGuttikonda/);
});

test('reports missing when the helper has not been built', () => {
  const a = new Assistant(['/nope/bit-ai']);
  a.start();
  assert.equal(a.status.state, 'missing');
});

test('streams an answer and passes tool actions through', async () => {
  const a = new Assistant([FAKE]);
  const ready = waitFor(a, 'status');
  a.start();
  assert.equal((await ready).state, 'ready');

  const replies = [];
  a.on('reply', (r) => replies.push(r));
  const id = a.ask("What's next?", 'Now: today.\nCalendar:\n- Event: CS 5200, 11:45 AM');
  const done = await waitFor(a, 'reply', (r) => r.done && r.id === id);
  assert.equal(done.text, 'Next up: Event: CS 5200, 11:45 AM.');
  assert.ok(replies.some((r) => !r.done && r.text === 'Next up:'));

  const action = waitFor(a, 'action');
  a.ask('remind me to submit lab 7 in an hour', '');
  const act = await action;
  assert.equal(act.action, 'addReminder');
  assert.equal(act.text, 'Submit Lab 7');
  a.stop();
});

test('passes on why Apple Intelligence is unavailable', async () => {
  process.env.FAKE_AI_UNAVAILABLE = 'Turn on Apple Intelligence in System Settings to talk to Bit.';
  const a = new Assistant([FAKE]);
  const status = waitFor(a, 'status');
  a.start();
  const s = await status;
  delete process.env.FAKE_AI_UNAVAILABLE;
  a.stop();
  assert.equal(s.state, 'unavailable');
  assert.match(s.reason, /Apple Intelligence/);
});

test('tools are only offered when the words ask for them', () => {
  const { toolsFor } = require('../src/main/assistant');
  assert.deepEqual(toolsFor("What's due this week?"), []);
  assert.deepEqual(toolsFor('Remind me to call home at 8'), ['addReminder']);
  assert.deepEqual(toolsFor('Help me focus for 25 min'), ['startFocus']);
  assert.deepEqual(toolsFor('How do I focus better when tired?'), []);
});

test("what's due comes from the data, never from the model", () => {
  const { quickAnswer } = require('../src/main/assistant');
  const now = new Date(2026, 11, 3, 23, 30).getTime();
  assert.equal(quickAnswer('Tell me a joke', {}, now), null);
  assert.match(quickAnswer("What's due this week?", { feeds: [{ name: 'Canvas', error: 'HTTP 401' }] }, now),
    /don't see anything due.*couldn't load Canvas \(HTTP 401\)/);
  assert.match(quickAnswer("What's due this week?", { feeds: [] }, now), /Connect tab/);
  const due = { kind: 'due', title: 'Lab 7 (CS 5010)', start: new Date(2026, 11, 4, 23, 59).getTime(), end: 0 };
  const text = quickAnswer("What's due this week?", { upcoming: [due], feeds: [{ name: 'Canvas', ok: true }] }, now);
  assert.equal(text, "Here's what's due:\n• Lab 7 (CS 5010), tomorrow at 11:59 PM");
  assert.equal(quickAnswer('Remind me to submit my homework tomorrow at 9', {}, now), null);
});

test("what's next lists today's classes and reminders", () => {
  const { quickAnswer } = require('../src/main/assistant');
  const now = new Date(2026, 11, 4, 9, 0).getTime();
  const cls = { kind: 'event', title: 'CS 5200', start: new Date(2026, 11, 4, 11, 45).getTime(), end: new Date(2026, 11, 4, 13, 25).getTime(), location: 'Snell 108' };
  const state = { upcoming: [cls], reminders: [{ text: 'Call home', at: new Date(2026, 11, 4, 20, 0).getTime() }], feeds: [{ name: 'Canvas', ok: true }] };
  assert.equal(quickAnswer("What's next?", state, now), 'Next up: CS 5200, today at 11:45 AM, Snell 108.');
  assert.equal(quickAnswer('What do I have today?', state, now), "Here's what you have for the rest of today:\n• CS 5200, today at 11:45 AM, Snell 108\n• Call home, today at 8:00 PM");
});
