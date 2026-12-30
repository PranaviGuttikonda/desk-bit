const { EventEmitter } = require('events');

const MINUTE = 60 * 1000;
const WATER_EVERY = 90 * MINUTE;
const STRETCH_EVERY = 60 * MINUTE;
const FOCUS_LENGTH = 25 * MINUTE;
const SNOOZE = 10 * MINUTE;

const MESSAGES = {
  water: 'Time for some water.',
  stretch: 'Stand up and stretch for a minute.',
  focusdone: 'Focus session done. Take a short break.',
};

/**
 * Decides when Bit should speak up.
 *
 * Given: the store holding reminders and settings.
 * Approach: check every few seconds for, in order, a finished focus session,
 * a due reminder, an alert from a connection (calendar, Canvas, GitHub), then
 * break nudges. Connection alerts and breaks wait while focusing. Only one alert is
 * open at a time; it stays open until the person presses Done or Snooze.
 * Emits 'alert' with { kind, text } and 'change' whenever state changes.
 */
class Scheduler extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.pending = null;
    this.focusUntil = 0;
    this.fired = new Set();
    this.queue = [];
    if (!store.get('lastWater')) store.set('lastWater', Date.now());
    if (!store.get('lastStretch')) store.set('lastStretch', Date.now());
  }

  start() {
    this.tick();
    this.timer = setInterval(() => this.tick(), 5000);
  }

  stop() {
    clearInterval(this.timer);
  }

  get reminders() {
    return this.store.get('reminders');
  }

  snapshot() {
    const due = (r) => r.snooze || r.at;
    return {
      reminders: [...this.reminders].sort((a, b) => due(a) - due(b)),
      settings: this.store.get('settings'),
      focusUntil: this.focusUntil,
      pending: this.pending,
      countdowns: this.countdowns(),
    };
  }

  /** Countdowns, soonest first, dropping any whose day has passed. */
  countdowns(now = Date.now()) {
    const today = new Date(now);
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return (this.store.get('countdowns') || []).filter((c) => c.date >= key).sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Given: { name, date: 'YYYY-MM-DD' }. Approach: keep it short and only real dates. */
  addCountdown({ name, date }) {
    const label = String(name || '').trim().slice(0, 40);
    if (!label || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return;
    const list = this.store.get('countdowns') || [];
    this.store.set('countdowns', [...list, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: label, date: String(date) }]);
    this.emit('change');
  }

  removeCountdown(id) {
    this.store.set('countdowns', (this.store.get('countdowns') || []).filter((c) => c.id !== id));
    this.emit('change');
  }

  tick() {
    const now = Date.now();
    if (this.focusUntil && now >= this.focusUntil) {
      this.focusUntil = 0;
      this.raise({ kind: 'focusdone', text: MESSAGES.focusdone });
      return;
    }
    if (this.pending) return;

    const reminder = this.reminders.find((r) => !this.fired.has(r.id) && (r.snooze || r.at) <= now);
    if (reminder) {
      this.fired.add(reminder.id);
      this.raise({ kind: 'reminder', text: reminder.text, ref: reminder.id });
      return;
    }
    // Urgent alerts (a dying battery) don't wait for a focus session to end.
    const i = this.queue.findIndex((a) => (a.at || 0) <= now && (a.urgent || !this.focusUntil));
    if (i < 0 && this.focusUntil) return;
    if (i >= 0) {
      const [alert] = this.queue.splice(i, 1);
      this.raise(alert);
      return;
    }
    if (this.focusUntil) return;

    const settings = this.store.get('settings');
    if (settings.water && now - this.store.get('lastWater') >= WATER_EVERY) {
      this.raise({ kind: 'water', text: MESSAGES.water });
    } else if (settings.stretch && now - this.store.get('lastStretch') >= STRETCH_EVERY) {
      this.raise({ kind: 'stretch', text: MESSAGES.stretch });
    }
  }

  raise(alert) {
    this.pending = alert;
    this.emit('alert', alert);
    this.emit('change');
  }

  /**
   * Given: an alert from a connection, { kind, text, label?, url?, key }.
   * Approach: queue it (once per key) and show it on the next free tick.
   */
  enqueue(alert) {
    if (this.pending?.key === alert.key || this.queue.some((a) => a.key === alert.key)) return;
    this.queue.push(alert);
    this.tick();
  }

  addReminder({ text, at, repeat }) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.store.set('reminders', [...this.reminders, { id, text, at, repeat, snooze: 0 }]);
    this.emit('change');
  }

  removeReminder(id) {
    this.store.set('reminders', this.reminders.filter((r) => r.id !== id));
    this.fired.delete(id);
    this.emit('change');
  }

  /**
   * Given: the open alert.
   * Approach: a one-time reminder is deleted, a repeating one moves to its next
   * day (skipping weekends for weekday reminders), a break restarts its timer.
   */
  done() {
    const alert = this.pending;
    if (!alert) return;
    if (alert.kind === 'reminder') {
      const list = this.reminders.flatMap((r) => {
        if (r.id !== alert.ref) return [r];
        if (r.repeat === 'once') return [];
        return [{ ...r, at: nextOccurrence(r), snooze: 0 }];
      });
      this.store.set('reminders', list);
      this.fired.delete(alert.ref);
    }
    if (alert.kind === 'water') this.store.set('lastWater', Date.now());
    if (alert.kind === 'stretch') this.store.set('lastStretch', Date.now());
    this.pending = null;
    this.emit('change');
  }

  snooze() {
    const alert = this.pending;
    if (!alert) return;
    const later = Date.now() + SNOOZE;
    if (alert.kind === 'reminder') {
      this.store.set('reminders', this.reminders.map((r) => (r.id === alert.ref ? { ...r, snooze: later } : r)));
      this.fired.delete(alert.ref);
    }
    if (alert.kind === 'water') this.store.set('lastWater', later - WATER_EVERY);
    if (alert.kind === 'stretch') this.store.set('lastStretch', later - STRETCH_EVERY);
    if (alert.key) this.queue.push({ ...alert, at: later });
    this.pending = null;
    this.emit('change');
  }

  toggleFocus(minutes = 25) {
    const length = [15, 25, 50].includes(minutes) ? minutes * MINUTE : FOCUS_LENGTH;
    this.focusUntil = this.focusUntil > Date.now() ? 0 : Date.now() + length;
    this.emit('change');
  }

  setSetting(key, value) {
    const settings = { ...this.store.get('settings'), [key]: value };
    this.store.set('settings', settings);
    if (key === 'water') this.store.set('lastWater', Date.now());
    if (key === 'stretch') this.store.set('lastStretch', Date.now());
    this.emit('change');
  }
}

/**
 * Given: a repeating reminder.
 * Approach: step forward one day at a time until the time is in the future,
 * skipping Saturday and Sunday for weekday reminders.
 */
function nextOccurrence(reminder) {
  const d = new Date(reminder.at);
  do {
    d.setDate(d.getDate() + 1);
  } while (d.getTime() <= Date.now() || (reminder.repeat === 'weekdays' && (d.getDay() === 0 || d.getDay() === 6)));
  return d.getTime();
}

module.exports = { Scheduler, nextOccurrence };
