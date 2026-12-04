const { execFile } = require('child_process');

// Apps that are for watching, whatever they show.
const VIDEO_APPS = ['QuickTime Player', 'IINA', 'VLC', 'TV', 'Netflix', 'Prime Video', 'Disney+', 'Infuse', 'Plex', 'Movist', 'zoom.us', 'FaceTime'];
// Video sites, matched against a browser window's title.
const VIDEO_SITES = /youtube|netflix|prime video|disney\+|hulu|\bmax\b|hbo|twitch|vimeo|crunchyroll|hotstar|jiocinema|peacock|paramount\+|apple tv|dailymotion|zee5|sonyliv/i;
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
function isWatching({ app = '', title = '' }, assertions = []) {
  if (VIDEO_APPS.includes(app)) return true;
  if (VIDEO_SITES.test(title)) return true;
  // Only the front app counts, so a video playing in some other window doesn't
  // hide Bit. Safari's playback runs in WebKit helper processes.
  const word = app.split(' ')[0].toLowerCase();
  const fromFront = (proc) => proc.toLowerCase().includes(word) || (app === 'Safari' && /webkit/i.test(proc));
  return Boolean(word) && assertions.some((a) => a.type === 'PreventUserIdleDisplaySleep'
    && !NOT_VIDEO.test(`${a.proc} ${a.label}`)
    && fromFront(a.proc));
}

/** Given: nothing. Approach: ask macOS which processes are keeping the display awake. */
function readAssertions() {
  return new Promise((resolve) => {
    execFile('pmset', ['-g', 'assertions'], { timeout: 3000 }, (err, stdout) => resolve(err ? [] : parseAssertions(stdout)));
  });
}

module.exports = { isWatching, parseAssertions, readAssertions, VIDEO_APPS };
