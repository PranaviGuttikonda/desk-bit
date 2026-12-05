const { execFile } = require('child_process');

// Apps that are for watching, whatever they show.
const VIDEO_APPS = ['QuickTime Player', 'IINA', 'VLC', 'TV', 'Netflix', 'Prime Video', 'Disney+', 'Infuse', 'Plex', 'Movist', 'zoom.us', 'FaceTime'];
// Video sites, matched against a browser tab's title and address.
const VIDEO_SITES = /youtube|youtu\.be|netflix|prime ?video|primevideo|disney\+|disneyplus|hulu|\bmax\b|max\.com|hbo|twitch|vimeo|crunchyroll|hotstar|jiocinema|peacock|paramount\+|paramountplus|apple tv|tv\.apple\.com|dailymotion|zee5|sonyliv/i;
// Browsers that can tell Bit which tab is showing, and how to ask them.
const CHROMIUM = ['Google Chrome', 'Brave Browser', 'Microsoft Edge', 'Arc', 'Chromium', 'Vivaldi', 'Opera'];
// Keep-awake tools also stop the display from sleeping, but aren't videos.
const NOT_VIDEO = /caffeinate|amphetamine|lungo|theine|\bbit\b|electron|zoom\.us helper/i;

/**
 * Given: the output of `pmset -g assertions`.
 * Approach: read the per-process lines, e.g.
 *   pid 349(Google Chrome): [0x...] 00:01:12 PreventUserIdleDisplaySleep named: "Video Wake Lock"
 * Returns [{ pid, proc, type, label }].
 */
function parseAssertions(text) {
  const out = [];
  const re = /pid (\d+)\(([^)]+)\): \[[^\]]*\]\s+[\d:]+\s+(\w+) named: "([^"]*)"/g;
  let m;
  while ((m = re.exec(text))) out.push({ pid: Number(m[1]), proc: m[2], type: m[3], label: m[4] });
  return out;
}

/**
 * Given: the front app, its window title, and the current power assertions.
 * Approach: a video is on when the app is a video player, a browser shows a
 * video site, or the front app is keeping the display awake (browsers and
 * players do this while a video plays, and stop when it pauses).
 */
function isWatching({ app = '', title = '', url = '' }, assertions = []) {
  if (VIDEO_APPS.includes(app)) return true;
  if (VIDEO_SITES.test(`${title} ${url}`)) return true;
  // Only the front app counts, so a video playing in some other window doesn't
  // hide Bit. Safari's playback runs in WebKit helper processes.
  const word = app.split(' ')[0].toLowerCase();
  const fromFront = (proc) => proc.toLowerCase().includes(word) || (app === 'Safari' && /webkit/i.test(proc));
  return Boolean(word) && assertions.some((a) => a.type === 'PreventUserIdleDisplaySleep'
    && !NOT_VIDEO.test(`${a.proc} ${a.label}`)
    && fromFront(a.proc));
}

/**
 * Given: the front app's name.
 * Approach: when it's a browser, ask it for the showing tab's title and
 * address. macOS doesn't always share window titles, and the address catches
 * a paused video too. The first time, macOS asks whether Bit may do this
 * (Automation). Resolves { title, url }, empty when it can't tell.
 */
function readBrowserTab(app) {
  let script = null;
  if (CHROMIUM.includes(app)) {
    script = `const t = Application(${JSON.stringify(app)}).windows[0].activeTab(); JSON.stringify({ title: t.title(), url: t.url() })`;
  } else if (app === 'Safari') {
    script = "const d = Application('Safari').documents[0]; JSON.stringify({ title: d.name(), url: d.url() })";
  }
  if (!script) return Promise.resolve({ title: '', url: '' });
  return new Promise((resolve) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 3000 }, (err, stdout) => {
      try { resolve(err ? { title: '', url: '' } : JSON.parse(stdout)); } catch { resolve({ title: '', url: '' }); }
    });
  });
}

/** Given: nothing. Approach: ask macOS which processes are keeping the display awake. */
function readAssertions() {
  return new Promise((resolve) => {
    execFile('pmset', ['-g', 'assertions'], { timeout: 3000 }, (err, stdout) => resolve(err ? [] : parseAssertions(stdout)));
  });
}

module.exports = { isWatching, parseAssertions, readAssertions, readBrowserTab, VIDEO_APPS };
