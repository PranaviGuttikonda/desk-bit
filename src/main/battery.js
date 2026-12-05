const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const LOW = 15;
const CRITICAL = 5;
const RESET = 20;

/**
 * Given: the output of `pmset -g batt`, e.g.
 *   Now drawing from 'Battery Power'
 *    -InternalBattery-0 (id=4653155)	15%; discharging; 0:45 remaining present: true
 * Approach: read the percentage and whether the charger is connected.
 * Returns { percent, plugged } or null on a Mac without a battery.
 */
function parseBattery(text) {
  const m = /(\d+)%;/.exec(text);
  if (!m) return null;
  return { percent: Number(m[1]), plugged: /AC Power/.test(text) };
}

/**
 * Given: what was already said and a new reading.
 * Approach: speak up once at 15% and once more at 5% while unplugged. After
 * the charger goes in, say thanks if Bit had asked for it; reset once the
 * battery is above 20% or charging.
 * Returns { said, event } where event is 'low', 'critical', 'thanks' or null.
 */
function nextBatteryEvent(said, { percent, plugged }) {
  if (plugged) return { said: { low: false, critical: false }, event: said.low ? 'thanks' : null };
  if (percent > RESET) return { said: { low: false, critical: false }, event: null };
  if (percent <= CRITICAL && !said.critical) return { said: { low: true, critical: true }, event: 'critical' };
  if (percent <= LOW && !said.low) return { said: { ...said, low: true }, event: 'low' };
  return { said, event: null };
}

/**
 * Watches the battery.
 * Approach: ask pmset every minute (every 20 seconds once it's getting low).
 * Emits 'event' with { type, percent } and 'change' with each reading.
 */
class BatteryWatcher extends EventEmitter {
  constructor() {
    super();
    this.state = null;
    this.said = { low: false, critical: false };
  }

  start() {
    if (process.platform !== 'darwin') return;
    const loop = () => {
      this.check();
      const soon = this.state && !this.state.plugged && this.state.percent <= RESET;
      this.timer = setTimeout(loop, soon ? 20000 : 60000);
    };
    loop();
  }

  stop() {
    clearTimeout(this.timer);
  }

  check() {
    execFile('pmset', ['-g', 'batt'], { timeout: 3000 }, (err, stdout) => {
      if (err) return;
      const reading = parseBattery(stdout);
      if (!reading) return;
      const changed = !this.state || reading.percent !== this.state.percent || reading.plugged !== this.state.plugged;
      this.state = { ...reading, low: !reading.plugged && reading.percent <= LOW };
      const { said, event } = nextBatteryEvent(this.said, reading);
      this.said = said;
      if (changed) this.emit('change', this.state);
      if (event) this.emit('event', { type: event, percent: reading.percent });
    });
  }
}

module.exports = { BatteryWatcher, parseBattery, nextBatteryEvent };
