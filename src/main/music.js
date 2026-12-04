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

module.exports = { MusicWatcher };
