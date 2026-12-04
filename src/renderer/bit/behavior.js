const SECOND = 1000;
const MINUTE = 60 * SECOND;

const isNight = () => {
  const h = new Date().getHours();
  return h >= 23 || h < 6;
};

function pick(options) {
  const total = options.reduce((sum, o) => sum + o.weight, 0);
  let r = Math.random() * total;
  for (const o of options) {
    r -= o.weight;
    if (r <= 0) return o;
  }
  return options[options.length - 1];
}

/**
 * Bit's personality: decides what Bit does when nothing needs your attention.
 *
 * Given: the animator, the cursor offset from Bit (about 20 updates a second)
 * and the app's base mood (focus, alert or idle).
 * Approach: three layers.
 *   1. Energy. Sleepiness follows how long the cursor has been still: drowsy,
 *      then a yawn, then asleep. Moving the cursor wakes Bit with a start.
 *      At night it gets sleepy sooner.
 *   2. Reactions. The cursor coming close makes Bit curious, hovering over it
 *      gets heart eyes, and shaking the mouse makes it dizzy.
 *   3. Idle life. Every 6 to 16 seconds while awake, pick a small random act
 *      (look around, wink, squint, tilt, bounce, hum, stretch, yawn).
 * Focus sessions and open alerts always win over all of this.
 */
export class Behavior {
  constructor(animator) {
    this.a = animator;
    this.energy = 'idle';
    this.lastMove = performance.now();
    this.nextAct = performance.now() + 4 * SECOND;
    this.cursor = { x: 0, y: 0 };
    this.near = false;
    this.hovering = false;
    this.lastLove = 0;
    this.lastCurious = 0;
    this.shakes = [];
    this.lastDir = 0;
    this.busyUntil = 0;
    this.headphones = true;
  }

  /** Given: the cursor offset from Bit's head in screen points. */
  onCursor(dx, dy) {
    const now = performance.now();
    const moved = Math.hypot(dx - this.cursor.x, dy - this.cursor.y);
    const vx = dx - this.cursor.x;
    this.cursor = { x: dx, y: dy };
    if (moved < 3) return;

    const wasAsleep = this.energy === 'sleepy' || this.energy === 'drowsy';
    this.lastMove = now;
    if (wasAsleep && this.base === 'idle') this.wake(this.energy === 'sleepy');

    // Shake: fast left/right reversals within a second.
    if (Math.abs(vx) > 45) {
      const dir = Math.sign(vx);
      if (dir !== this.lastDir) this.shakes.push(now);
      this.lastDir = dir;
      this.shakes = this.shakes.filter((t) => now - t < 1000);
      if (this.shakes.length >= 5 && now > this.busyUntil) {
        this.shakes = [];
        this.act(() => { this.a.express('dizzy', 1800); this.a.gesture('wobble', 1800); }, 2000);
      }
    }

    const near = Math.hypot(dx, dy) < 160;
    if (near && !this.near && now - this.lastCurious > 20 * SECOND && now > this.busyUntil) {
      this.lastCurious = now;
      this.act(() => this.a.express('curious', 1200), 1200);
    }
    this.near = near;
  }

  onHover(over) {
    const now = performance.now();
    if (over && !this.hovering && this.energy === 'idle' && now - this.lastLove > 15 * SECOND && now > this.busyUntil) {
      this.lastLove = now;
      this.act(() => { this.a.express('love', 1600); this.a.gesture('bounce', 650); }, 1700);
    }
    this.hovering = over;
  }

  wake(fromSleep) {
    this.energy = 'idle';
    this.a.setBaseMood('idle');
    this.act(() => {
      this.a.express('surprised', fromSleep ? 900 : 500);
      if (fromSleep) this.a.gesture('bounce', 600);
    }, 1000);
    this.nextAct = performance.now() + 5 * SECOND;
  }

  /** Music is playing: count it as activity, and wake him if he dozed off. */
  keepAwake() {
    const wasAsleep = this.energy === 'sleepy' || this.energy === 'drowsy';
    this.lastMove = performance.now();
    if (wasAsleep && this.base === 'idle') this.wake(false);
  }

  act(fn, ms) {
    fn();
    this.busyUntil = performance.now() + ms;
  }

  /** Given: the app's base mood. Called a few times a second. */
  tick(base) {
    const now = performance.now();
    this.base = base;
    if (base !== 'idle') {
      this.a.setBaseMood(base);
      this.energy = 'idle';
      this.lastMove = now;
      return;
    }

    const still = now - this.lastMove;
    const night = isNight();
    const drowsyAfter = night ? 40 * SECOND : 2.5 * MINUTE;
    const sleepAfter = night ? 2 * MINUTE : 6 * MINUTE;
    const energy = still > sleepAfter ? 'sleepy' : still > drowsyAfter ? 'drowsy' : 'idle';

    if (energy !== this.energy) {
      if (energy === 'sleepy') this.act(() => { this.a.express('yawn', 1800); this.a.gesture('yawn', 1800); }, 1800);
      this.energy = energy;
    }
    // Let a yawn finish before the eyes close.
    if (now > this.busyUntil || energy !== 'sleepy') this.a.setBaseMood(energy);

    if (now < this.nextAct || now < this.busyUntil) return;
    if (energy === 'drowsy') {
      if (Math.random() < 0.5) this.act(() => { this.a.express('yawn', 1600); this.a.gesture('yawn', 1600); }, 1700);
      this.nextAct = now + 15 * SECOND + Math.random() * 15 * SECOND;
      return;
    }
    if (energy !== 'idle') return;

    this.idleAct(night);
    this.nextAct = now + 6 * SECOND + Math.random() * 10 * SECOND;
  }

  idleAct(night) {
    const a = this.a;
    const side = Math.random() < 0.5 ? -1 : 1;
    const choice = pick([
      { weight: 3, run: () => { a.gaze(side * 0.9, 0.1, 900); setTimeout(() => a.gaze(-side * 0.9, -0.2, 800), 950); }, ms: 1800 },
      { weight: 2, run: () => a.express('wink', 650), ms: 700 },
      { weight: 2, run: () => a.express('happy', 1300), ms: 1300 },
      { weight: 2, run: () => { a.gesture('tilt', 1500, side); a.express('curious', 1500); }, ms: 1500 },
      { weight: 1.5, run: () => { a.gesture('bounce', 650); a.express('happy', 900); }, ms: 900 },
      { weight: this.headphones ? 2 : 0, run: () => { a.express('hum', 4200); a.gesture('bob', 4200); }, ms: 4300 },
      { weight: 1, run: () => { a.gesture('stretch', 1700); a.express('yawn', 1700); }, ms: 1700 },
      { weight: night ? 3 : 0.4, run: () => { a.gesture('yawn', 1800); a.express('yawn', 1800); }, ms: 1800 },
      { weight: 1.5, run: () => { a.blinkNow(); setTimeout(() => a.blinkNow(), 300); }, ms: 600 },
      { weight: 1, run: () => a.gesture('nod', 900), ms: 900 },
    ]);
    this.act(choice.run, choice.ms);
  }
}
