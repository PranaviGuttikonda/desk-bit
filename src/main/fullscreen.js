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
  if (!front) return 'no';
  const b = front.kCGWindowBounds;
  // Menu bar and its status items live on layers 24 and 25; macOS hides them in full screen.
  const menuBar = windows.some((w) => w.kCGWindowLayer === 24 || w.kCGWindowLayer === 25);
  const screens = $.NSScreen.screens.js.map((s) => s.frame.size);
  const full = screens.some((s) => {
    if (Math.abs(s.width - b.Width) > 2) return false;
    if (Math.abs(s.height - b.Height) < 2) return true;
    // On Macs with a notch, full-screen apps stop just below it.
    return !menuBar && b.Height >= s.height - 60;
  });
  return full ? 'yes' : 'no';
}`;

/**
 * Watches for full-screen apps on macOS.
 *
 * Given: the app's own process id (so Bit's window is never counted).
 * Approach: every 1.5 seconds ask macOS for the front-most normal window. It
 * counts as full screen when it is as wide as a display and either exactly as
 * tall, or (on Macs with a notch) nearly as tall while the menu bar is hidden.
 * A maximized window does not count because the menu bar is still showing.
 * Emits 'change' with true or false.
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
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT, String(this.pid)], { timeout: 3000 }, (err, stdout) => {
      this.busy = false;
      const active = !err && stdout.trim() === 'yes';
      if (active !== this.active) {
        this.active = active;
        this.emit('change', active);
      }
    });
  }
}

module.exports = { FullscreenWatcher };
