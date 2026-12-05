const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const IDLE_RESET = 10 * 60 * 1000;

/**
 * Talks to bit-ai, the Swift helper that runs Apple's on-device model.
 *
 * Given: the folders where the helper may live.
 * Approach: start it once, send one JSON request per line, and turn its JSON
 * lines back into events. Restart it if it exits, at most a few times.
 * Emits 'status' ({ state: 'missing' | 'checking' | 'ready' | 'unavailable', reason }),
 * 'reply' ({ id, text, done }), 'error' ({ id, message }), 'action' and
 * 'voice' (listening, level, heard and listenError messages).
 */
class Assistant extends EventEmitter {
  constructor(candidates) {
    super();
    this.candidates = candidates;
    this.child = null;
    this.status = { state: 'checking', reason: null };
    this.seq = 0;
    this.restarts = 0;
    this.lastAsk = 0;
  }

  binary() {
    return this.candidates.find((p) => p && fs.existsSync(p)) || null;
  }

  start() {
    const bin = this.binary();
    if (!bin) {
      this.setStatus({ state: 'missing', reason: 'Build the AI helper first: npm run build:ai' });
      return;
    }
    this.child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    readline.createInterface({ input: this.child.stdout }).on('line', (line) => this.onLine(line));
    this.child.stderr.on('data', (d) => console.log('[bit-ai]', String(d).trim()));
    this.child.on('error', (err) => this.setStatus({ state: 'unavailable', reason: err.message }));
    this.child.on('exit', () => {
      this.child = null;
      if (this.stopped) return;
      if (this.restarts++ < 3) setTimeout(() => this.start(), 1000);
      else this.setStatus({ state: 'unavailable', reason: 'The AI helper keeps stopping.' });
    });
    this.send({ id: 'status', type: 'status' });
  }

  stop() {
    this.stopped = true;
    this.child?.kill();
  }

  setStatus(status) {
    this.status = status;
    this.emit('status', status);
  }

  send(message) {
    if (!this.child) return false;
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
    return true;
  }

  onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    switch (msg.type) {
      case 'status':
        this.setStatus(msg.available ? { state: 'ready', reason: null } : { state: 'unavailable', reason: msg.reason });
        break;
      case 'chunk': this.emit('reply', { id: msg.id, text: msg.text, done: false }); break;
      case 'done': this.emit('reply', { id: msg.id, text: msg.text, done: true }); break;
      case 'error': this.emit('error', { id: msg.id, message: msg.message }); break;
      case 'action': this.emit('action', msg); break;
      case 'listening':
      case 'level':
      case 'heard':
      case 'listenError':
        this.emit('voice', msg);
        break;
      default:
    }
  }

  /**
   * Given: the question and a short description of the user's schedule.
   * Approach: after 10 quiet minutes start a fresh conversation, since the
   * on-device model has a small context window. Returns the request id.
   */
  ask(text, context) {
    const id = String(++this.seq);
    if (Date.now() - this.lastAsk > IDLE_RESET) this.send({ type: 'reset' });
    this.lastAsk = Date.now();
    if (!this.send({ id, type: 'ask', text, context, tools: toolsFor(text) })) {
      setImmediate(() => this.emit('error', { id, message: this.status.reason || 'The AI helper is not running.' }));
    }
    return id;
  }

  reset() {
    this.send({ type: 'reset' });
  }

  /** Starts the microphone; returns false if the helper isn't running. */
  listen() {
    return this.send({ type: 'listen' });
  }

  stopListening() {
    this.send({ type: 'stopListening' });
  }
}

/**
 * Given: reminders, upcoming calendar items, GitHub status and now.
 * Approach: a compact plain-text summary the model reads before each
 * question, capped so it fits the on-device model's small context window.
 */
function describeSchedule({ reminders = [], upcoming = [], feeds = [], github = {}, focusUntil = 0 }, now = Date.now()) {
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const lines = [`Now: ${day(now)}, ${time(now)}.`];

  const items = upcoming.filter((i) => i.end > now).slice(0, 8);
  if (items.length) {
    lines.push('Calendar:');
    for (const i of items) {
      const when = i.allDay ? `${day(i.start)} (all day)` : `${day(i.start)} ${time(i.start)}`;
      const kind = i.kind === 'due' ? 'Due' : 'Event';
      lines.push(`- ${kind}: ${i.title}, ${i.kind === 'due' ? 'due ' : ''}${when}${i.location ? `, ${i.location}` : ''}`);
    }
  } else {
    lines.push(`Calendar: no classes, events or due dates. ${calendarGap(feeds)} Do not invent any.`);
  }

  const rems = reminders.slice(0, 6);
  lines.push(rems.length ? 'Reminders:' : 'Reminders: none.');
  for (const r of rems) lines.push(`- ${r.text}, ${day(r.snooze || r.at)} ${time(r.snooze || r.at)}${r.repeat !== 'once' ? ` (${r.repeat})` : ''}`);

  if (focusUntil > now) lines.push(`Focusing until ${time(focusUntil)}.`);
  lines.push(github.status === 'on' ? `GitHub: connected as ${github.login}.` : 'GitHub: not connected.');
  return lines.join('\n');
}

/** Says why the calendar is empty: nothing connected, a link failing, or truly nothing. */
function calendarGap(feeds = []) {
  const broken = feeds.filter((f) => f.error);
  if (!feeds.length) return 'No calendar is connected yet, so due dates are unknown.';
  if (broken.length) return `${broken.map((f) => f.name).join(' and ')} could not be loaded, so due dates are unknown.`;
  return 'The connected calendars have nothing in the next 7 days.';
}

/**
 * Given: the user's question.
 * Approach: only offer a tool when the words ask for it, so a small model
 * can't set reminders or start timers nobody wanted.
 */
function toolsFor(question) {
  const tools = [];
  if (/\b(remind|reminder|remember|don'?t let me forget|ping me|nudge me)\b/i.test(question)) tools.push('addReminder');
  if (/\b(start|begin|help me|let'?s|i want to|i need to|time to)\b.*\b(focus|study|pomodoro|deep work)\b/i.test(question)
    || /^\s*(focus|study|pomodoro)\b/i.test(question)) tools.push('startFocus');
  return tools;
}

/**
 * Given: the question and Bit's data.
 * Approach: questions about what's due or what's coming up are answered
 * straight from the data, never by the model, so the answer can't contain
 * made-up assignments. Returns null for anything else.
 */
function quickAnswer(question, { reminders = [], upcoming = [], feeds = [] }, now = Date.now()) {
  const q = question.toLowerCase();
  if (toolsFor(question).length) return null;
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (t) => {
    const d = new Date(t);
    const today = new Date(now);
    const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  };
  const gap = () => {
    const broken = feeds.filter((f) => f.error);
    if (!feeds.length) return " I don't have a calendar yet. Add your Canvas or calendar link in the Connect tab and I'll keep track.";
    if (broken.length) return ` Heads up: I couldn't load ${broken.map((f) => f.name).join(' and ')} (${broken[0].error}), so I might be missing things. Check the link in the Connect tab.`;
    return '';
  };
  const list = (items) => items.map((i) => `• ${i.title}, ${day(i.start)}${i.allDay ? '' : ` at ${time(i.start)}`}${i.location ? `, ${i.location}` : ''}`).join('\n');

  if (/\b(due|deadlines?|assignments?|homework|hw|submit|submissions?)\b/.test(q)) {
    const due = upcoming.filter((i) => i.kind === 'due' && i.start > now);
    if (!due.length) return `I don't see anything due in the next 7 days.${gap()}`;
    return `Here's what's due:\n${list(due)}${gap()}`;
  }

  if (/\b(next|today|tonight|tomorrow|schedule|classes|class|lectures?|meetings?|calendar|agenda|plans?)\b/.test(q)) {
    const wantTomorrow = /\btomorrow\b/.test(q);
    const start = new Date(now);
    if (wantTomorrow) start.setDate(start.getDate() + 1);
    const dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const dayEnd = dayStart + 86400000;
    const from = wantTomorrow ? dayStart : now;
    const items = [
      ...upcoming.filter((i) => i.end > from && i.start < dayEnd),
      ...reminders.map((r) => ({ title: r.text, start: r.snooze || r.at, end: r.snooze || r.at })).filter((r) => r.start >= from && r.start < dayEnd),
    ].sort((a, b) => a.start - b.start);
    const when = wantTomorrow ? 'tomorrow' : 'for the rest of today';
    if (/\bnext\b/.test(q) && !wantTomorrow) {
      const next = [...upcoming.filter((i) => i.start > now), ...reminders.map((r) => ({ title: r.text, start: r.snooze || r.at }))].sort((a, b) => a.start - b.start)[0];
      if (!next) return `Nothing coming up that I can see.${gap()}`;
      return `Next up: ${next.title}, ${day(next.start)} at ${time(next.start)}${next.location ? `, ${next.location}` : ''}.${gap()}`;
    }
    if (!items.length) return `Nothing on the calendar ${when}.${gap()}`;
    return `Here's what you have ${when}:\n${list(items)}${gap()}`;
  }
  return null;
}

/** Where the helper lives: inside the built app, or in the repo after npm run build:ai. */
function helperCandidates(appRoot, resourcesPath) {
  return [
    process.env.BIT_AI_PATH,
    resourcesPath && path.join(resourcesPath, 'bit-ai'),
    path.join(appRoot, 'native', 'BitAI', '.build', 'release', 'bit-ai'),
  ];
}

module.exports = { Assistant, describeSchedule, helperCandidates, quickAnswer, toolsFor };
