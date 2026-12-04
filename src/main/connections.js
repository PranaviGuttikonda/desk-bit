const { EventEmitter } = require('events');
const { parseEvents, expand } = require('./ical');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const FEED_EVERY = 15 * MINUTE;
const LATE_OK = 20 * MINUTE;
const LOOK_AHEAD = 7 * DAY;
const SEEN_FOR = 14 * DAY;

const GITHUB_API = 'https://api.github.com';
const GITHUB_REASONS = {
  review_requested: 'Review requested',
  mention: 'Mentioned you',
  team_mention: 'Mentioned your team',
  assign: 'Assigned to you',
  ci_activity: 'CI',
  author: 'Your PR',
  comment: 'New comment',
  state_change: 'Status changed',
};

/**
 * Pulls in things Bit should know about from outside: calendar feeds (classes,
 * meetings, Canvas due dates) and GitHub notifications.
 *
 * Given: the store and a crypto pair { encrypt, decrypt } for the GitHub token.
 * Approach: re-read every feed every 15 minutes and keep the next 7 days of
 * occurrences; every 30 seconds work out which heads-ups are due and emit each
 * once ('alert'). GitHub is polled at the interval GitHub asks for.
 * Emits 'alert' with { kind, label, text, url, key } and 'change'.
 */
class Connections extends EventEmitter {
  constructor(store, crypto, fetchImpl = globalThis.fetch) {
    super();
    this.store = store;
    this.crypto = crypto;
    this.fetch = fetchImpl;
    this.items = [];
    this.feedStatus = {};
    this.github = { status: 'off', login: null, error: null };
    this.githubSince = Date.now();
    this.githubModified = null;
    this.githubTimer = null;
    if (!store.get('feeds')) store.set('feeds', []);
    if (!store.get('seen')) store.set('seen', {});
  }

  start() {
    this.syncFeeds();
    this.feedTimer = setInterval(() => this.syncFeeds(), FEED_EVERY);
    this.checkTimer = setInterval(() => this.check(), 30 * 1000);
    if (this.token()) this.connectGithub();
  }

  stop() {
    clearInterval(this.feedTimer);
    clearInterval(this.checkTimer);
    clearTimeout(this.githubTimer);
  }

  snapshot() {
    return {
      feeds: this.store.get('feeds').map((f) => ({ ...f, ...(this.feedStatus[f.id] || {}) })),
      upcoming: this.items.filter((i) => i.end > Date.now()).slice(0, 8).map(({ key, kind, title, start, end, allDay, location, url }) => ({ key, kind, title, start, end, allDay, location, url })),
      github: { ...this.github, hasToken: Boolean(this.store.get('githubToken')) },
    };
  }

  // ---- calendar feeds ------------------------------------------------------

  addFeed(url, name) {
    const clean = normalizeUrl(url);
    if (!clean) return false;
    const id = Date.now().toString(36);
    const label = (name || '').trim() || guessName(clean);
    this.store.set('feeds', [...this.store.get('feeds'), { id, url: clean, name: label }]);
    this.syncFeeds();
    return true;
  }

  removeFeed(id) {
    this.store.set('feeds', this.store.get('feeds').filter((f) => f.id !== id));
    delete this.feedStatus[id];
    this.items = this.items.filter((i) => i.feed !== id);
    this.emit('change');
  }

  /**
   * Given: the saved feed URLs.
   * Approach: download each one, expand repeating events over the next week,
   * and label each occurrence a deadline (Canvas assignments) or an event.
   */
  async syncFeeds() {
    const feeds = this.store.get('feeds');
    const now = Date.now();
    const next = [];
    await Promise.all(feeds.map(async (feed) => {
      try {
        const res = await this.fetch(feed.url, { headers: { Accept: 'text/calendar' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Not a calendar feed');
        for (const ev of expand(parseEvents(text), now - DAY, now + LOOK_AHEAD)) {
          const kind = isDeadline(ev) ? 'due' : 'event';
          next.push({ ...ev, kind, feed: feed.id, title: cleanTitle(ev.title || 'Untitled'), key: `${feed.id}:${ev.uid}:${ev.start}` });
        }
        this.feedStatus[feed.id] = { ok: true, error: null, synced: Date.now() };
      } catch (err) {
        // Keep the last good items from this feed if a refresh fails.
        next.push(...this.items.filter((i) => i.feed === feed.id));
        this.feedStatus[feed.id] = { ok: false, error: err.message, synced: this.feedStatus[feed.id]?.synced || 0 };
      }
    }));
    this.items = next.sort((a, b) => a.start - b.start);
    this.check();
    this.emit('change');
  }

  /**
   * Given: the upcoming items and the settings.
   * Approach: an event gets one heads-up a few minutes before it starts; a
   * deadline gets one the evening before (or a day before) and one 2 hours
   * before. A heads-up fires once, and only if it is not more than 20 minutes
   * late, so opening the laptop does not replay a day of alerts.
   */
  check(now = Date.now()) {
    const settings = this.store.get('settings') || {};
    const seen = this.store.get('seen');
    let changed = false;
    for (const item of this.items) {
      for (const h of headsUps(item, settings)) {
        const key = `${item.key}:${h.tag}`;
        if (seen[key] || h.at > now || now - h.at > LATE_OK) continue;
        seen[key] = now;
        changed = true;
        this.emit('alert', { kind: item.kind === 'due' ? 'due' : 'class', label: h.label, text: h.text, url: item.url || null, key });
      }
    }
    for (const [k, t] of Object.entries(seen)) {
      if (now - t > SEEN_FOR) { delete seen[k]; changed = true; }
    }
    if (changed) this.store.set('seen', seen);
  }

  // ---- GitHub --------------------------------------------------------------

  token() {
    const saved = this.store.get('githubToken');
    if (!saved) return null;
    try { return this.crypto.decrypt(saved); } catch { return null; }
  }

  async setGithubToken(token) {
    const clean = String(token || '').trim();
    clearTimeout(this.githubTimer);
    if (!clean) {
      this.store.set('githubToken', null);
      this.github = { status: 'off', login: null, error: null };
      this.emit('change');
      return;
    }
    this.store.set('githubToken', this.crypto.encrypt(clean));
    this.githubSince = Date.now();
    this.githubModified = null;
    await this.connectGithub();
  }

  async gh(path, extra = {}) {
    return this.fetch(GITHUB_API + path, {
      headers: {
        Authorization: `Bearer ${this.token()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...extra,
      },
    });
  }

  async connectGithub() {
    this.github = { status: 'checking', login: null, error: null };
    this.emit('change');
    try {
      const res = await this.gh('/user');
      if (res.status === 401) throw new Error('Token was rejected');
      if (!res.ok) throw new Error(`GitHub said ${res.status}`);
      const user = await res.json();
      this.github = { status: 'on', login: user.login, error: null };
      this.emit('change');
      this.pollGithub();
    } catch (err) {
      this.github = { status: 'error', login: null, error: err.message };
      this.emit('change');
      this.githubTimer = setTimeout(() => this.connectGithub(), 5 * MINUTE);
    }
  }

  /**
   * Given: a working token.
   * Approach: ask for notifications with If-Modified-Since so unchanged polls
   * are free, alert once for each thread updated since Bit connected, and
   * wait as long as GitHub's X-Poll-Interval says before asking again.
   */
  async pollGithub() {
    let wait = MINUTE;
    try {
      const res = await this.gh('/notifications', this.githubModified ? { 'If-Modified-Since': this.githubModified } : {});
      wait = Math.max(MINUTE, (Number(res.headers.get('x-poll-interval')) || 60) * 1000);
      if (res.status === 401 || res.status === 403) {
        const hint = res.status === 403 ? 'Token needs the "notifications" scope' : 'Token was rejected';
        this.github = { ...this.github, status: 'error', error: hint };
        this.emit('change');
        wait = 5 * MINUTE;
      } else if (res.ok) {
        this.githubModified = res.headers.get('last-modified') || this.githubModified;
        const threads = await res.json();
        const seen = this.store.get('seen');
        for (const t of threads.reverse()) {
          const updated = Date.parse(t.updated_at);
          const key = `gh:${t.id}:${t.updated_at}`;
          if (!t.unread || updated < this.githubSince || seen[key]) continue;
          seen[key] = Date.now();
          this.emit('alert', {
            kind: 'github',
            label: GITHUB_REASONS[t.reason] || 'GitHub',
            text: `${t.repository?.name || 'repo'}: ${t.subject?.title || 'New activity'}`,
            url: githubUrl(t),
            key,
          });
        }
        this.store.set('seen', seen);
        if (this.github.status !== 'on') { this.github = { ...this.github, status: 'on', error: null }; this.emit('change'); }
      }
    } catch (err) {
      this.github = { ...this.github, status: 'error', error: 'Offline, will retry' };
      this.emit('change');
    }
    this.githubTimer = setTimeout(() => this.pollGithub(), wait);
  }
}

/**
 * Given: one occurrence and the settings.
 * Approach: return the moments Bit should speak up about it, with the text.
 */
function headsUps(item, settings) {
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (item.kind === 'due') {
    if (settings.canvas === false) return [];
    const list = [{ tag: '2h', at: item.start - 2 * HOUR, label: 'Due soon', text: `${item.title} is due at ${time(item.start)}` }];
    // The night before at 8 PM, or a full day before when that is earlier in the day.
    const evening = new Date(item.start - DAY);
    evening.setHours(20, 0, 0, 0);
    const before = Math.min(evening.getTime(), item.start - DAY);
    if (item.start - before >= 12 * HOUR) list.push({ tag: 'eve', at: before, label: 'Due tomorrow', text: `${item.title} is due tomorrow at ${time(item.start)}` });
    return list;
  }
  if (item.allDay || settings.classes === false) return [];
  const lead = 10 * MINUTE;
  const where = item.location ? ` in ${item.location}` : '';
  return [{ tag: 'soon', at: item.start - lead, label: 'Coming up', text: `${item.title} starts at ${time(item.start)}${where}` }];
}

/** Canvas marks assignments with UIDs like "event-assignment-123". */
function isDeadline(ev) {
  return /assignment|quiz|discussion_topic/i.test(ev.uid || '') || /\bdue\b/i.test(ev.title || '');
}

/** Drops Canvas' trailing "[Course Name]" when it repeats a long course title. */
function cleanTitle(title) {
  const m = /^(.*?)\s*\[([^\]]+)\]$/.exec(title);
  if (!m) return title;
  const code = /([A-Z]{2,5})\s?(\d{3,4})/.exec(m[2]);
  return code ? `${m[1]} (${code[1]} ${code[2]})` : m[1];
}

function normalizeUrl(url) {
  const text = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const u = new URL(text);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function guessName(url) {
  const host = new URL(url).hostname;
  if (/instructure|canvas/.test(host)) return 'Canvas';
  if (/google/.test(host)) return 'Google Calendar';
  if (/outlook|office/.test(host)) return 'Outlook';
  if (/icloud/.test(host)) return 'iCloud';
  return host;
}

/** Turns a notification's API URL into the page a person would open. */
function githubUrl(t) {
  const api = t.subject?.url;
  if (api) {
    return api
      .replace('https://api.github.com/repos/', 'https://github.com/')
      .replace(/\/pulls\/(\d+)$/, '/pull/$1')
      .replace(/\/commits\/([0-9a-f]+)$/, '/commit/$1');
  }
  if (t.subject?.type === 'CheckSuite') return `${t.repository.html_url}/actions`;
  return t.repository?.html_url || 'https://github.com/notifications';
}

module.exports = { Connections, headsUps, cleanTitle, isDeadline, normalizeUrl, githubUrl };
