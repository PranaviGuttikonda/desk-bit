const { execFile } = require('child_process');
const { EventEmitter } = require('events');

// Asks Spotify and Apple Music, if they are already open, whether they are
// playing. running() checks without launching an app that is closed.
const SCRIPT = `
function run() {
  for (const name of ['Spotify', 'Music']) {
    try {
      const player = Application(name);
      if (!player.running()) continue;
      if (player.playerState() !== 'playing') continue;
      const track = player.currentTrack();
      return JSON.stringify({ playing: true, app: name, track: track.name(), artist: track.artist() });
    } catch (e) {}
  }
  return JSON.stringify({ playing: false });
}`;

// Plays, pauses or skips in Spotify or Apple Music. Only an app that is
// already open is used: the one playing, else the first one open.
const CONTROL = (action) => `
function run() {
  const open = ['Spotify', 'Music'].map((n) => Application(n)).filter((p) => { try { return p.running(); } catch (e) { return false; } });
  if (!open.length) return JSON.stringify({ ok: false, reason: 'none' });
  const player = open.find((p) => p.playerState() === 'playing') || open[0];
  const act = ${JSON.stringify(action)};
  if (act === 'pause') player.pause();
  else if (act === 'play') player.play();
  else if (act === 'next') player.nextTrack();
  else if (act === 'previous') player.previousTrack();
  // Spotify reports the new state a moment after it changes, so wait for it
  // (up to 2 seconds) before saying what happened.
  const want = act === 'pause' ? 'paused' : act === 'play' ? 'playing' : null;
  for (let i = 0; i < 10; i++) {
    delay(0.2);
    if (!want || player.playerState() === want) break;
  }
  let track = '';
  try { track = player.currentTrack().name(); } catch (e) {}
  return JSON.stringify({ ok: true, app: player.name(), state: player.playerState(), track });
}`;

/**
 * Given: 'play', 'pause', 'next' or 'previous'.
 * Approach: one osascript call. Resolves to { ok, app, state, track } or
 * { ok: false, reason } where reason is 'none' (no player open),
 * 'denied' (Automation refused) or 'error'. Never rejects.
 */
function controlMusic(action) {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve({ ok: false, reason: 'error' });
    execFile('osascript', ['-l', 'JavaScript', '-e', CONTROL(action)], { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, reason: /not allowed|-1743|authoriz/i.test(String(stderr)) ? 'denied' : 'error' });
      try { resolve(JSON.parse(stdout)); } catch { resolve({ ok: false, reason: 'error' }); }
    });
  });
}

/**
 * Given: what controlMusic resolved to.
 * Approach: say what actually happened, so Bit never claims an action
 * that didn't take place.
 */
function musicReply(action, r) {
  if (!r.ok) {
    if (r.reason === 'none') return "I don't see Spotify or Music open, so there's nothing for me to control.";
    if (r.reason === 'denied') return "macOS didn't let me control your music. Allow Bit under System Settings › Privacy & Security › Automation.";
    return "I tried, but your music app didn't respond.";
  }
  const song = r.track ? ` (${r.track})` : '';
  if (action === 'pause') return r.state === 'playing' ? `I asked ${r.app} to pause, but it's still playing.` : `Paused ${r.app}.`;
  if (action === 'play') return r.state === 'playing' ? `${r.app} is playing${song}.` : `I asked ${r.app} to play, but it didn't start.`;
  if (action === 'next') return `Skipped ahead${song}.`;
  return `Went back${song}.`;
}

/**
 * Watches whether music is playing on the Mac.
 *
 * Given: nothing.
 * Approach: every 3 seconds ask Spotify and Apple Music through osascript.
 * The first time, macOS asks whether Bit may control them (Automation); if
 * that is refused the check simply says nothing is playing.
 * Emits 'change' with { playing, app, track, artist } when it changes.
 */
class MusicWatcher extends EventEmitter {
  constructor() {
    super();
    this.state = { playing: false };
    this.busy = false;
  }

  start() {
    if (process.platform !== 'darwin' || this.timer) return;
    this.timer = setInterval(() => this.check(), 3000);
    this.check();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.state.playing) this.update({ playing: false });
  }

  check() {
    if (this.busy) return;
    this.busy = true;
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT], { timeout: 4000 }, (err, stdout) => {
      this.busy = false;
      let next = { playing: false };
      if (!err) {
        try { next = JSON.parse(stdout); } catch {}
      }
      this.update(next);
    });
  }

  update(next) {
    const same = next.playing === this.state.playing && next.track === this.state.track;
    this.state = next;
    if (!same) this.emit('change', next);
  }
}

module.exports = { MusicWatcher, controlMusic, musicReply };
