const { execFile } = require('child_process');
const { EventEmitter } = require('events');

// Lists on-screen windows front to back (CGWindowListCopyWindowInfo) and
// reports whether the front-most normal window fills a whole display.
// Window sizes and layers are readable without Screen Recording permission.
const SCRIPT = `
ObjC.import('CoreGraphics');
ObjC.import('AppKit');
function run(argv) {
  const self = Number(argv[0]);
  const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0))) || [];
  const front = windows.find((w) => w.kCGWindowLayer === 0 && w.kCGWindowOwnerPID !== self && w.kCGWindowAlpha > 0 && w.kCGWindowBounds.Width > 200);
  // The menu bar and its status items live on layers 24 and 25; macOS hides them in full screen.
  const menuBar = windows.some((w) => w.kCGWindowLayer === 24 || w.kCGWindowLayer === 25);
  const screens = $.NSScreen.screens.js.map((s) => ({ w: s.frame.size.width, h: s.frame.size.height }));
  let full = false;
  if (front) {
    const b = front.kCGWindowBounds;
    full = screens.some((s) => Math.abs(s.w - b.Width) <= 2 && (Math.abs(s.h - b.Height) <= 2 || !menuBar));
  }
  return JSON.stringify({
    full,
    menuBar,
    front: front ? front.kCGWindowOwnerName + ' ' + Math.round(front.kCGWindowBounds.Width) + 'x' + Math.round(front.kCGWindowBounds.Height) : 'none',
    screens: screens.map((s) => s.w + 'x' + s.h).join(', '),
  });
}`;

/**
 * Watches for full-screen apps on macOS.
 *
 * Given: the app's own process id (so Bit's window is never counted).
 * Approach: every 1.5 seconds ask macOS for the front-most normal window. It
 * counts as full screen when it is as wide as a display and either exactly as
 * tall or the menu bar is hidden (on Macs with a notch, full-screen apps stop
 * below it, so the height alone is not enough). A maximized window does not
 * count because the menu bar is still showing. Logs what it sees whenever
 * that changes, and emits 'change' with true or false.
 * Any error counts as "not full screen" so Bit never disappears by mistake.
 */
class FullscreenWatcher extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.active = false;
    this.busy = false;
  }

  start() {
    if (process.platform !== 'darwin') return;
    this.timer = setInterval(() => this.check(), 1500);
    this.check();
  }

  stop() {
    clearInterval(this.timer);
  }

  check() {
    if (this.busy) return;
    this.busy = true;
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT, String(this.pid)], { timeout: 3000 }, (err, stdout, stderr) => {
      this.busy = false;
      let result = { full: false };
      let line;
      if (err) {
        line = `check failed: ${(stderr || err.message).trim()}`;
      } else {
        try {
          result = JSON.parse(stdout);
          line = `front window: ${result.front}, menu bar ${result.menuBar ? 'showing' : 'hidden'}, screen ${result.screens} -> ${result.full ? 'full screen' : 'normal'}`;
        } catch {
          line = `unexpected output: ${stdout.trim()}`;
        }
      }
      if (line !== this.lastLine) {
        this.lastLine = line;
        console.log(`[bit] ${line}`);
      }
      if (result.full !== this.active) {
        this.active = result.full;
        this.emit('change', this.active);
      }
    });
  }
}

module.exports = { FullscreenWatcher };
