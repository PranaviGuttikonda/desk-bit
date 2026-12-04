const test = require('node:test');
const assert = require('node:assert');
const { Connections, headsUps, cleanTitle, normalizeUrl, githubUrl } = require('../src/main/connections');

const HOUR = 60 * 60 * 1000;

function memoryStore(data = {}) {
  return { data: { settings: {}, ...data }, get(k) { return this.data[k]; }, set(k, v) { this.data[k] = v; } };
}
const plain = { encrypt: (t) => `x:${t}`, decrypt: (t) => t.slice(2) };

function response(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

const ics = (events) => `BEGIN:VCALENDAR\r\n${events.join('\r\n')}\r\nEND:VCALENDAR`;
const utc = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

test('a deadline gets an evening-before and a 2-hour heads-up', () => {
  const due = new Date(2026, 11, 5, 23, 59).getTime();
  const list = headsUps({ kind: 'due', title: 'Lab 7', start: due }, {});
  const tags = Object.fromEntries(list.map((h) => [h.tag, h.at]));
  assert.equal(tags['2h'], due - 2 * HOUR);
  assert.equal(tags.eve, new Date(2026, 11, 4, 20, 0).getTime());
});

test('a class gets a heads-up 10 minutes before, none for all-day events', () => {
  const start = new Date(2026, 11, 7, 11, 45).getTime();
  const [h] = headsUps({ kind: 'event', title: 'CS 5200', start, location: 'Snell 108' }, {});
  assert.equal(h.at, start - 10 * 60 * 1000);
  assert.match(h.text, /Snell 108/);
  assert.equal(headsUps({ kind: 'event', title: 'Holiday', start, allDay: true }, {}).length, 0);
  assert.equal(headsUps({ kind: 'event', title: 'CS 5200', start }, { classes: false }).length, 0);
});

test('Canvas titles keep a short course code', () => {
  assert.equal(cleanTitle('Lab 7 [CS 5010 Programming Design Paradigm SEC 01 Fall 2026]'), 'Lab 7 (CS 5010)');
  assert.equal(cleanTitle('Plain title'), 'Plain title');
});

test('calendar links must be https or webcal', () => {
  assert.equal(normalizeUrl('webcal://p01.calendar.example.com/x.ics'), 'https://p01.calendar.example.com/x.ics');
  assert.equal(normalizeUrl('http://insecure.example.com/x.ics'), null);
  assert.equal(normalizeUrl('not a url'), null);
});

test('GitHub API links become page links', () => {
  assert.equal(githubUrl({ subject: { url: 'https://api.github.com/repos/a/b/pulls/12' } }), 'https://github.com/a/b/pull/12');
  assert.equal(githubUrl({ subject: { type: 'CheckSuite', url: null }, repository: { html_url: 'https://github.com/a/b' } }), 'https://github.com/a/b/actions');
});

test('syncing a Canvas feed alerts once, and not for heads-ups long past', async () => {
  const now = Date.now();
  const due = now + 2 * HOUR - 60 * 1000; // its 2-hour heads-up was a minute ago
  const old = now + 2 * HOUR - 3 * HOUR; // its heads-up was an hour ago
  const body = ics([
    'BEGIN:VEVENT', 'UID:event-assignment-1', `DTSTART:${utc(due)}`, 'SUMMARY:Lab 7 [CS 5010 PDP]', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:event-assignment-2', `DTSTART:${utc(old)}`, 'SUMMARY:Old lab', 'END:VEVENT',
  ]);
  const store = memoryStore({ feeds: [{ id: 'f1', url: 'https://canvas.example.edu/feed.ics', name: 'Canvas' }] });
  const c = new Connections(store, plain, async () => response(body));
  const alerts = [];
  c.on('alert', (a) => alerts.push(a));
  await c.syncFeeds();
  c.check();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'due');
  assert.match(alerts[0].text, /^Lab 7 \(CS 5010\) is due at/);
  assert.equal(c.snapshot().upcoming.length, 1); // the old one is already past
  assert.equal(c.snapshot().feeds[0].ok, true);
});

test('a failing feed keeps its last items and reports the error', async () => {
  const now = Date.now();
  const body = ics(['BEGIN:VEVENT', 'UID:e1', `DTSTART:${utc(now + 5 * HOUR)}`, 'SUMMARY:Seminar', 'END:VEVENT']);
  let fail = false;
  const store = memoryStore({ feeds: [{ id: 'f1', url: 'https://cal.example.com/a.ics', name: 'Cal' }] });
  const c = new Connections(store, plain, async () => (fail ? response('', { status: 500 }) : response(body)));
  await c.syncFeeds();
  fail = true;
  await c.syncFeeds();
  const snap = c.snapshot();
  assert.equal(snap.upcoming[0].title, 'Seminar');
  assert.equal(snap.feeds[0].error, 'HTTP 500');
});

test('GitHub: connects, stores the token encrypted, alerts for new threads only', async () => {
  const store = memoryStore();
  const later = new Date(Date.now() + 1000).toISOString();
  const earlier = new Date(Date.now() - HOUR).toISOString();
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    if (url.endsWith('/user')) return response(JSON.stringify({ login: 'PranaviGuttikonda' }));
    return response(JSON.stringify([
      { id: '1', unread: true, reason: 'review_requested', updated_at: later, subject: { title: 'Add peek mode', url: 'https://api.github.com/repos/p/desk-bit/pulls/3' }, repository: { name: 'desk-bit' } },
      { id: '2', unread: true, reason: 'mention', updated_at: earlier, subject: { title: 'Old', url: null }, repository: { name: 'x' } },
    ]), { headers: { 'x-poll-interval': '60', 'last-modified': 'Thu, 03 Dec 2026 20:00:00 GMT' } });
  };
  const c = new Connections(store, plain, fetch);
  const alerts = [];
  c.on('alert', (a) => alerts.push(a));
  await c.setGithubToken('ghp_secret');
  await new Promise((r) => setImmediate(r));
  c.stop();
  assert.equal(store.get('githubToken'), 'x:ghp_secret');
  assert.equal(calls[0].auth, 'Bearer ghp_secret');
  assert.equal(c.snapshot().github.login, 'PranaviGuttikonda');
  assert.equal(alerts.length, 1);
  assert.deepEqual([alerts[0].label, alerts[0].text, alerts[0].url], ['Review requested', 'desk-bit: Add peek mode', 'https://github.com/p/desk-bit/pull/3']);
});
