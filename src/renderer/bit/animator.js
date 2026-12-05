import { drawFace } from './face.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const approach = (from, to, rate, dt) => from + (to - from) * Math.min(1, dt * rate);
const CONFETTI_COLORS = ['#7CE0A3', '#8DB8F0', '#FFB547', '#F3F5F8'];

/**
 * Moves Bit every frame.
 *
 * Given: the parts from createBit().
 * Approach: keep a small state object (mood, cursor direction, current
 * notification) and ease every joint toward a target pose each frame.
 * A notification is a timeline in seconds: 0 to 1.1 the ears twitch and
 * dots load, from 0.35 Bit leans in, from 1.2 it does the gesture for that
 * kind, and around 4.6 it eases back.
 */
export class Animator {
  constructor(parts, { reduceMotion = false } = {}) {
    this.p = parts;
    this.reduce = reduceMotion;
    this.presence = 1;
    this.presenceTarget = 1;
    this.fade = 1;
    this.clip = 0;
    this.waveBye = true;
    this.duckLevel = 0;
    this.st = {
      mood: 'idle', baseMood: 'idle', happyUntil: 0,
      notice: null, noticeStart: 0, noticeUntil: 0, confetti: [],
      lookX: 0, lookY: 0, eyeX: 0, eyeY: 0,
      blink: 0, blinkStart: 0, nextBlink: 0, focusUntil: 0,
      face: null, expr: null, exprUntil: 0,
      gazeX: 0, gazeY: 0, gazeUntil: 0,
      gesture: null, gestureStart: 0, gestureMs: 1, gestureDir: 1,
      thinking: false,
      vibing: false, vibe: 0,
      listening: false, speaking: false, level: 0,
    };
  }

  /** Grooves along while music plays: head nods on the beat, a little sway and notes on the screen. */
  setVibing(on) {
    this.st.vibing = on;
  }

  /** Listening face: sound bars on his screen that follow your voice. */
  setListening(on) {
    this.st.listening = on;
    if (!on) this.st.level = 0;
  }

  /** Given: microphone loudness 0..1. */
  setLevel(value) {
    this.st.level = value;
  }

  /** Speaking face: the bars move on their own while he reads an answer out. */
  setSpeaking(on) {
    this.st.speaking = on;
  }

  /** Shows thinking dots on the screen while the assistant works on an answer. */
  setThinking(on) {
    this.st.thinking = on;
  }

  /** Shows a short-lived face (wink, love, surprised, hum, yawn, curious, dizzy, happy) for `ms`. */
  express(name, ms) {
    this.st.expr = name;
    this.st.exprUntil = performance.now() + ms;
  }

  /** Looks somewhere on purpose for `ms`, ignoring the cursor meanwhile. */
  gaze(x, y, ms) {
    Object.assign(this.st, { gazeX: clamp(x, -1, 1), gazeY: clamp(y, -1, 1), gazeUntil: performance.now() + ms });
  }

  /** Plays a body gesture: bounce, stretch, tilt, nod, shake, bob, yawn or wobble. `dir` flips a tilt. */
  gesture(name, ms, dir = 1) {
    Object.assign(this.st, { gesture: name, gestureStart: performance.now(), gestureMs: ms, gestureDir: dir });
  }

  blinkNow() {
    this.st.nextBlink = 0;
  }

  /** Points Bit's eyes and head toward a direction, each axis in -1..1. */
  look(x, y) {
    this.st.lookX = clamp(x, -1, 1);
    this.st.lookY = clamp(y, -1, 1);
  }

  setBaseMood(mood) {
    this.st.baseMood = mood;
  }

  setFocusUntil(ms) {
    this.st.focusUntil = ms;
  }

  cheer(ms = 1800) {
    this.st.happyUntil = performance.now() + ms;
  }

  /**
   * Given: whether Bit should be on screen.
   * Approach: animate `presence` between 0 and 1. Arriving: Bit climbs up
   * from behind his ledge: his head peeks over, he looks around, grabs the
   * edge, hauls himself up and lands. Leaving: he waves bye and sinks
   * back down behind it.
   */
  setPresence(visible, { wave = true } = {}) {
    const target = visible ? 1 : 0;
    const midway = this.presence > 0.001 && this.presence < 0.999;
    const turning = target !== this.presenceTarget && midway;
    this.presenceTarget = target;
    // A quiet exit (switching spots, or ducking out of a full-screen video)
    // skips the goodbye wave and starts sinking right away. No wave either if
    // he isn't all the way up yet.
    if (!visible) this.waveBye = wave && !this.st.peek && !turning;
    if (visible && this.presence > 0.99) this.presence = 0;
    // Turning around halfway: continue from the height he is at now instead
    // of jumping to wherever the other animation would be at this point.
    if (turning) this.presence = this.matchHeight(this.lastEnter ?? 0);
  }

  /** Finds the point in the current animation whose height is closest to `enter`. */
  matchHeight(enter) {
    let best = this.presence, bestGap = Infinity;
    for (let i = 0; i <= 100; i++) {
      const presence = i / 100;
      const gap = Math.abs(this.heightAt(presence) - enter);
      if (gap < bestGap - 1e-6) { best = presence; bestGap = gap; }
    }
    return best;
  }

  /** Bit's height offset at a point of the arriving or leaving animation (no side effects). */
  heightAt(presence) {
    const smoothStep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    if (this.presenceTarget === 0) {
      const q = 1 - presence;
      const from = this.waveBye ? 0.45 : 0;
      return q < from ? 0 : -2.4 * smoothStep((q - from) / (1 - from));
    }
    const q = presence;
    if (this.st.peek) return -1.9 * (1 - smoothStep(q));
    if (q < 0.2) return -2.2 + 1.6 * smoothStep(q / 0.2);
    if (q < 0.43) return -0.6 + (q < 0.35 ? 0 : 0.1 * smoothStep((q - 0.35) / 0.08));
    if (q < 0.68) { const k = smoothStep((q - 0.43) / 0.25); return -0.5 * (1 - k) - 0.05 * k; }
    return 0;
  }

  /** Peeking over the bottom edge of a full-screen app. */
  setPeek(peek) {
    this.st.peek = peek;
    if (!peek) this.st.duck = false;
  }

  /** While peeking, sink out of sight (cursor nearby) or come back up. */
  setDuck(duck) {
    this.st.duck = duck;
  }

  notify(kind) {
    const now = performance.now();
    Object.assign(this.st, { notice: kind, noticeStart: now, noticeUntil: now + 4800 });
    this.st.confetti = Array.from({ length: 26 }, () => ({
      x: Math.random() * 512,
      speed: 110 + Math.random() * 160,
      phase: Math.random() * 334,
      size: 12 + Math.random() * 10,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
    }));
  }

  update(now, dt) {
    const { p, st, reduce } = this;
    const n = st.notice && now < st.noticeUntil ? (now - st.noticeStart) / 1000 : -1;
    const env = (a, b, f) => (n < 0 ? 0 : smooth((n - a) / f) * (1 - smooth((n - (b - f)) / f)));
    const kind = n >= 0 ? st.notice : null;
    const t = now / 1000;
    st.mood = now < st.happyUntil ? 'happy' : st.baseMood;
    // Peeking from a full-screen app, only the face plays along: no body
    // moves, which would pop more of him up over the edge.
    const calm = n < 0 && (st.mood === 'idle' || st.mood === 'drowsy');
    // The focus buddy's stern look and head shake also show during a focus session.
    const scolding = n < 0 && st.mood === 'focus';
    const bodyFree = (calm || (scolding && st.gesture === 'shake')) && !st.peek;
    const faceOk = calm || (scolding && st.expr === 'stern');
    st.face = faceOk && st.expr && now < st.exprUntil ? st.expr : null;

    // Gestures run 0..1 over their length; `pulse` rises and falls once.
    const g = bodyFree && st.gesture ? (now - st.gestureStart) / st.gestureMs : 2;
    const gesture = g >= 0 && g < 1 && !reduce ? st.gesture : null;
    const pulse = gesture ? Math.sin(g * Math.PI) : 0;

    const follow = st.mood === 'sleepy' ? 0 : n >= 0 ? 0.25 : 1;
    const gazing = calm && now < st.gazeUntil;
    st.eyeX = approach(st.eyeX, gazing ? st.gazeX : st.lookX * follow, gazing ? 6 : 8, dt);
    st.eyeY = approach(st.eyeY, gazing ? st.gazeY : st.lookY * follow, gazing ? 6 : 8, dt);

    const lean = st.peek ? 0 : env(0.35, 4.6, 0.5);
    const act = env(1.2, 4.2, 0.35);
    p.bot.rotation.x = approach(p.bot.rotation.x, lean * 0.11, 6, dt);
    p.bot.position.z = approach(p.bot.position.z, lean * 0.28, 6, dt);

    const twitch = reduce ? 0 : Math.sin(now / 38) * 0.4 * env(0, 1.25, 0.2);
    p.earL.rotation.x = twitch;
    p.earR.rotation.x = -twitch;
    p.cups[0].rotation.x = twitch * 0.5;
    p.cups[1].rotation.x = -twitch * 0.5;

    // Head
    const tilt = st.mood === 'sleepy' ? 0.22 : st.mood === 'drowsy' ? 0.16 : st.mood === 'focus' ? 0.14 : 0.08;
    let headX = tilt + st.eyeY * 0.16;
    let headZ = 0;
    let headY = 0;
    if (gesture === 'tilt') headZ = 0.26 * pulse * st.gestureDir;
    if (gesture === 'nod') headX += Math.sin(g * Math.PI * 4) * 0.09;
    // A disapproving "no no": quick turns left and right.
    if (gesture === 'shake') headY = Math.sin(g * Math.PI * 6) * 0.32 * pulse;
    if (gesture === 'bob') { headX += Math.sin(t * 7.5) * 0.08; headZ = Math.sin(t * 3.75) * 0.08; }
    if (gesture === 'yawn' || gesture === 'stretch') headX -= 0.18 * pulse;
    if (gesture === 'wobble') { headZ = Math.sin(t * 12) * 0.14 * pulse; headY = Math.cos(t * 12) * 0.2 * pulse; }
    // Music: nod down on every beat at a steady 104 BPM and sway every two
    // beats. Fades in and out, and gives way to gestures and notifications.
    const groove = st.vibing && n < 0 && !st.peek && !gesture && !reduce && st.mood !== 'sleepy';
    st.vibe = approach(st.vibe, groove ? 1 : 0, 3, dt);
    if (st.vibe > 0.01) {
      const beat = t * (104 / 60);
      headX += (0.5 - 0.5 * Math.cos(beat * Math.PI * 2)) * 0.13 * st.vibe;
      headZ += Math.sin(beat * Math.PI) * 0.07 * st.vibe;
    }
    if (n >= 0) {
      headX = kind === 'stretch' ? 0.02 - 0.12 * act : 0.02;
      if (kind === 'reminder' || kind === 'water') headZ = -0.08 * act;
      if (kind === 'focusdone' && !reduce) headZ = Math.sin(t * 9) * 0.09 * act;
    }
    const wiggle = st.mood === 'alert' && n < 0 && !reduce ? Math.sin(now / 45) * 0.07 * Math.max(0, Math.sin(now / 450)) ** 6 : 0;
    p.head.rotation.y = approach(p.head.rotation.y, st.eyeX * 0.35 + headY, 5, dt);
    p.head.rotation.x = approach(p.head.rotation.x, headX, 5, dt);
    p.head.rotation.z = approach(p.head.rotation.z, (st.mood === 'alert' && n < 0 ? -0.1 : 0) + headZ + wiggle, 12, dt);

    // Breathing
    const breath = reduce ? 0 : Math.sin(t * (st.mood === 'sleepy' ? 1.1 : st.mood === 'drowsy' ? 1.5 : 2.1));
    p.torso.scale.set(1 + breath * 0.008, 1 + breath * 0.018, 1 + breath * 0.008);
    p.neck.position.y = 0.92 + breath * 0.018;

    // Arms: x swings forward and up, z swings out to the side.
    const sway = reduce ? 0 : Math.sin(t * 9);
    let lx = 0, lz = -0.28, rx = 0, rz = 0.28;
    if (kind === 'reminder' || kind === 'water') {
      rx = -2.45 * act + (reduce ? 0 : Math.sin(now / 90) * 0.14 * act);
      rz = 0.28 * (1 - act) - 0.4 * act;
    }
    if (kind === 'stretch') { lz = -0.28 - 2.6 * act; rz = 0.28 + 2.6 * act; }
    if (kind === 'focusdone') { lz = -0.28 - (0.55 + 0.4 * sway) * act; rz = 0.28 + (0.55 - 0.4 * sway) * act; }
    if (gesture === 'stretch') { lz = -0.28 - 2.5 * pulse; rz = 0.28 + 2.5 * pulse; }
    if (gesture === 'yawn') { lz = -0.28 - 1.2 * pulse; rz = 0.28 + 1.2 * pulse; }
    if (gesture === 'bob') { lz = -0.28 - 0.25 * (1 + Math.sin(t * 7.5)); rz = 0.28 + 0.25 * (1 - Math.sin(t * 7.5)); }
    if (gesture === 'bounce') { lz = -0.28 - 0.5 * pulse; rz = 0.28 + 0.5 * pulse; }
    p.shoulderL.rotation.x = approach(p.shoulderL.rotation.x, lx, 10, dt);
    p.shoulderL.rotation.z = approach(p.shoulderL.rotation.z, lz, 10, dt);
    p.shoulderR.rotation.x = approach(p.shoulderR.rotation.x, rx, 10, dt);
    p.shoulderR.rotation.z = approach(p.shoulderR.rotation.z, rz, 10, dt);

    const shimmy = kind === 'focusdone' ? sway * act : 0;
    p.squash.rotation.z = shimmy * 0.05 + (gesture === 'bob' ? Math.sin(t * 3.75) * 0.03 : 0);
    p.squash.position.x = shimmy * 0.05;
    const reach = kind === 'stretch' ? 0.06 * act : gesture === 'stretch' ? 0.05 * pulse : 0;
    // Small hop: squash before and after, lift in the middle.
    let hop = 0, hopSquash = 0;
    if (gesture === 'bounce') {
      if (g < 0.2) hopSquash = Math.sin((g / 0.2) * Math.PI) * 0.1;
      else if (g < 0.85) hop = Math.sin(((g - 0.2) / 0.65) * Math.PI) * 0.28;
      else hopSquash = Math.sin(((g - 0.85) / 0.15) * Math.PI) * 0.08;
    }

    // Arriving and leaving (see setPresence). Bit comes up from behind the
    // surface he stands on (the top edge of a window, the bottom of the
    // screen) and goes back down behind it. While he moves, the page clips
    // him at his feet line (`clip`), so that edge reads as a real ledge.
    const arriving = this.presenceTarget === 1;
    const leaveTime = this.waveBye ? 1 : 0.8;
    this.presence = arriving ? Math.min(1, this.presence + dt / (st.peek ? 1.1 : 3.2)) : Math.max(0, this.presence - dt / leaveTime);
    let enter = 0, crouch = 0;
    const size = 1;
    this.fade = 1;
    this.clip = !reduce && this.presence < 1 ? 1 : 0;
    if (reduce) {
      this.fade = this.presence;
    } else if (!arriving && this.presence < 1) {
      const q = 1 - this.presence;
      const sinkFrom = this.waveBye ? 0.45 : 0;
      if (q < sinkFrom) {
        // Wave bye with the arm nearest to you, out to the side and a little
        // forward, below the big head, so you can see it.
        const up = smooth(q / 0.12);
        p.shoulderL.rotation.x = -0.55 * up;
        p.shoulderL.rotation.z = -0.28 - up * (1.3 + Math.sin(q * 42) * 0.4);
        st.face = 'happy';
      } else {
        // Sink smoothly back down behind the edge (ease in and out, no jolt).
        const r = (q - sinkFrom) / (1 - sinkFrom);
        enter = -2.4 * smooth(r);
      }
    } else if (arriving && this.presence < 1) {
      const q = this.presence;
      if (st.peek) {
        // Full screen: rise calmly over the screen's edge.
        enter = -1.9 * (1 - smooth(q));
      } else {
        // Climb up over the ledge, slowly and cutely: his head peeks over,
        // he looks around, grabs the edge, pulls himself up, does a tiny
        // step-hop onto it and lands happy.
        const span = (a, b) => clamp((q - a) / (b - a), 0, 1);
        const PEEK_AT = -0.6;
        let grip = 0;
        st.face = null;
        if (q < 0.2) {
          enter = -2.2 + (2.2 + PEEK_AT) * smooth(span(0, 0.2));
        } else if (q < 0.35) {
          enter = PEEK_AT;
          st.eyeX = Math.sin(span(0.2, 0.35) * Math.PI * 2) * 0.7;
          st.face = 'curious';
        } else if (q < 0.43) {
          grip = smooth(span(0.35, 0.43));
          enter = PEEK_AT + 0.1 * grip;
        } else if (q < 0.68) {
          const k = smooth(span(0.43, 0.68));
          enter = (PEEK_AT + 0.1) * (1 - k) - 0.05 * k;
          grip = 1;
          crouch = -0.04 * Math.sin(k * Math.PI);
        } else if (q < 0.84) {
          // Tiny step-hop onto the edge, barely off the ground.
          const k = span(0.68, 0.84);
          enter = -0.05 * (1 - k) + Math.sin(k * Math.PI) * 0.1;
          grip = 1 - smooth(k);
        } else {
          crouch = Math.sin(span(0.84, 1) * Math.PI) * 0.1;
          st.face = 'happy';
        }
        // Gripping: arms out to the sides, past the edges of his head, hands
        // resting on the ledge.
        p.shoulderL.rotation.x = -0.3 * grip;
        p.shoulderR.rotation.x = -0.3 * grip;
        p.shoulderL.rotation.z = -0.28 - 1.35 * grip;
        p.shoulderR.rotation.z = 0.28 + 1.35 * grip;
      }
    }
    this.duckLevel = approach(this.duckLevel, st.peek && st.duck ? 1 : 0, 7, dt);
    this.lastEnter = enter;
    const sink = -enter + this.duckLevel * 1.1, duck = crouch;
    // The shadow belongs to a Bit standing on the ground: it fades while he is below it.
    p.shadow.material.opacity = clamp(1 + enter / 0.6, 0, 1) * (1 - Math.max(0, hop) * 1.2) * size * this.fade;
    p.shadow.visible = !st.peek;
    p.bot.scale.setScalar(size);
    p.lift.position.y = hop - sink;
    const sq = duck + hopSquash;
    p.squash.scale.set((1 - reach * 0.4) * (1 + sq * 0.6), (1 + reach) * (1 - sq), (1 - reach * 0.4) * (1 + sq * 0.6));

    // Random blinks
    if (now > st.nextBlink) { st.blinkStart = now; st.nextBlink = now + (st.mood === 'drowsy' ? 1200 : 1800) + Math.random() * 3600; }
    const b = (now - st.blinkStart) / (st.mood === 'drowsy' ? 320 : 140);
    st.blink = b >= 0 && b < 2 ? (b < 1 ? b : 2 - b) : 0;

    drawFace(p.face, st, now, n);
  }
}
