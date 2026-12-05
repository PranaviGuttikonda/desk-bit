const { execFile } = require('child_process');
const { EventEmitter } = require('events');

// Asks System Events about the front-most app: whether any of its windows is
// in full screen (the AXFullScreen accessibility attribute) and where its
// front window is. Needs Accessibility permission for the app that runs Bit.
const SCRIPT = `
function run() {
  const se = Application('System Events');
  const front = se.applicationProcesses.whose({ frontmost: true });
  if (!front.length) return JSON.stringify({ full: false, app: 'none', bounds: null });
  const app = front[0];
  const windows = app.windows();
  let full = false;
  for (const w of windows) {
    try {
      if (w.attributes.byName('AXFullScreen').value()) { full = true; break; }
    } catch (e) {}
  }
  let bounds = null;
  let title = '';
  if (windows.length) {
    // Browsers name the window after the page; some apps only answer one way.
    try { title = windows[0].attributes.byName('AXTitle').value() || ''; } catch (e) {}
    if (!title) { try { title = windows[0].name() || ''; } catch (e) {} }
    if (!title) { try { title = windows[0].title() || ''; } catch (e) {} }
    try {
      const p = windows[0].position();
      const s = windows[0].size();
      bounds = { x: p[0], y: p[1], w: s[0], h: s[1] };
    } catch (e) {}
  }
  return JSON.stringify({ full, app: app.name(), bounds, title });
}`;

const SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';

// Bit keeps you company over these even in full screen: they are where you work.
const WORK_APPS = ['Code', 'Cursor', 'Terminal', 'iTerm2', 'IntelliJ IDEA', 'PyCharm', 'CLion', 'Xcode'];

/**
 * Watches for full-screen apps on macOS.
 *
 * Given: nothing.
 * Approach: every 0.7 seconds ask macOS, through System Events, whether the
 * front-most app has a window in full screen. Window sizes are not enough:
 * on Macs with a notch a full-screen window is the same size as a maximized
 * one. Coding apps in WORK_APPS never count. Emits 'change' with true or
 * false, 'window' with { app, bounds, title } after every good check (so Bit can sit
 * on the front window), and 'blocked' once if macOS refuses because
 * Accessibility permission has not been given yet. A failed check keeps the last answer, because
 * switching apps can make a single check fail.
 */
class FullscreenWatcher extends EventEmitter {
  constructor() {
    super();
    this.active = false;
    this.busy = false;
    this.blocked = false;
    this.refusals = 0;
    this.seen = null;
  }

  start() {
    if (process.platform !== 'darwin') return;
    this.timer = setInterval(() => this.check(), 700);
    this.check();
  }

  stop() {
    clearInterval(this.timer);
  }

  check() {
    if (this.busy) return;
    this.busy = true;
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT], { timeout: 4000 }, (err, stdout, stderr) => {
      this.busy = false;
      let full = this.active;
      let line = null;
      if (err) {
        // -1719 also means "that window just went away", so only the words
        // macOS uses for a refusal count as missing permission.
        // A single refusal can be a hiccup while apps switch; three in a row
        // means the permission really is missing.
        const message = (stderr || err.message).trim().split('\n').pop();
        if (/not allowed|assistive access|-1743|-25211/i.test(message)) {
          this.refusals += 1;
          if (this.refusals >= 3) {
            line = `needs Accessibility permission to spot full-screen apps (${message})`;
            full = false;
            if (!this.blocked) {
              this.blocked = true;
              this.emit('blocked');
            }
          }
        }
      } else {
        try {
          const result = JSON.parse(stdout);
          this.blocked = false;
          this.refusals = 0;
          const work = WORK_APPS.includes(result.app);
          full = Boolean(result.full) && !work;
          const title = result.title ? ` "${String(result.title).slice(0, 40)}"` : '';
          line = `front app: ${result.app}${title} -> ${result.full ? (work ? 'full screen (work app, Bit stays)' : 'full screen') : 'normal'}`;
          this.emit('window', { app: result.app, bounds: result.bounds, title: result.title || '', full });
        } catch {
          line = `unexpected output: ${stdout.trim()}`;
        }
      }
      if (line && line !== this.lastLine) {
        this.lastLine = line;
        console.log(`[bit] ${line}`);
      }
      // macOS's full-screen animation can report on, off, on within a second:
      // only switch after two checks in a row agree.
      if (full !== this.active) {
        if (this.seen === full) {
          this.active = full;
          this.seen = null;
          this.emit('change', full);
        } else {
          this.seen = full;
        }
      } else {
        this.seen = null;
      }
    });
  }
}

module.exports = { FullscreenWatcher, SETTINGS_URL, WORK_APPS };
