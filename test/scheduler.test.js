const test = require('node:test');
const assert = require('node:assert');
const { Scheduler, nextOccurrence } = require('../src/main/scheduler');

class MemoryStore {
  constructor(data) { this.data = data; }
  get(key) { return this.data[key]; }
  set(key, value) { this.data[key] = value; }
}

const makeScheduler = (reminders = [], settings = {}) =>
  new Scheduler(new MemoryStore({ reminders, settings: { water: false, stretch: false, ...settings } }));

test('a due reminder raises one alert', () => {
  const s = makeScheduler([{ id: 'a', text: 'Submit lab', at: Date.now() - 1000, repeat: 'once', snooze: 0 }]);
  const alerts = [];
  s.on('alert', (a) => alerts.push(a));
  s.tick();
  s.tick();
  assert.strictEqual(alerts.length, 1);
  assert.deepStrictEqual(alerts[0], { kind: 'reminder', text: 'Submit lab', ref: 'a' });
});

test('done removes a one-time reminder', () => {
  const s = makeScheduler([{ id: 'a', text: 'x', at: Date.now() - 1000, repeat: 'once', snooze: 0 }]);
  s.tick();
  s.done();
  assert.strictEqual(s.reminders.length, 0);
  assert.strictEqual(s.pending, null);
});

test('done moves a daily reminder to the future', () => {
  const s = makeScheduler([{ id: 'a', text: 'x', at: Date.now() - 1000, repeat: 'daily', snooze: 0 }]);
  s.tick();
  s.done();
  assert.ok(s.reminders[0].at > Date.now());
});

test('snooze delays the reminder by ten minutes', () => {
  const s = makeScheduler([{ id: 'a', text: 'x', at: Date.now() - 1000, repeat: 'once', snooze: 0 }]);
  s.tick();
  s.snooze();
  const wait = s.reminders[0].snooze - Date.now();
  assert.ok(wait > 9 * 60 * 1000 && wait <= 10 * 60 * 1000);
});

test('weekday reminders skip the weekend', () => {
  const friday = new Date(2030, 0, 4, 9, 0).getTime(); // Jan 4 2030 is a Friday
  const next = new Date(nextOccurrence({ at: friday, repeat: 'weekdays' }));
  assert.ok(next.getDay() >= 1 && next.getDay() <= 5);
});

test('break nudges wait while focusing', () => {
  const s = makeScheduler([], { water: true });
  s.store.set('lastWater', Date.now() - 2 * 60 * 60 * 1000);
  s.toggleFocus();
  s.tick();
  assert.strictEqual(s.pending, null);
  s.toggleFocus();
  s.tick();
  assert.strictEqual(s.pending.kind, 'water');
});

test('countdowns are saved sorted and drop off once their day has passed', () => {
  const { Scheduler } = require('../src/main/scheduler');
  const data = { settings: {}, reminders: [] };
  const s = new Scheduler({ get: (k) => data[k], set: (k, v) => { data[k] = v; } });
  s.addCountdown({ name: 'Trip', date: '2099-03-01' });
  s.addCountdown({ name: 'Finals', date: '2099-01-10' });
  s.addCountdown({ name: 'Old', date: '2001-01-01' });
  s.addCountdown({ name: '', date: '2099-01-01' });
  s.addCountdown({ name: 'Bad date', date: 'soon' });
  assert.deepEqual(s.snapshot().countdowns.map((c) => c.name), ['Finals', 'Trip']);
  s.removeCountdown(s.snapshot().countdowns[0].id);
  assert.deepEqual(s.snapshot().countdowns.map((c) => c.name), ['Trip']);
});
