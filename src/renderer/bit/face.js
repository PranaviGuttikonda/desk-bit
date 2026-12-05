const WHITE = '#F3F5F8';
const EYE_W = 78;

function roundRect(cx, x, y, w, h, r) {
  cx.beginPath();
  cx.moveTo(x + r, y);
  cx.arcTo(x + w, y, x + w, y + h, r);
  cx.arcTo(x + w, y + h, x, y + h, r);
  cx.arcTo(x, y + h, x, y, r);
  cx.arcTo(x, y, x + w, y, r);
  cx.closePath();
}

const icons = {
  reminder(cx, mx, my) {
    cx.lineWidth = 16;
    roundRect(cx, mx - 70, my - 58, 140, 128, 22);
    cx.stroke();
    cx.beginPath();
    cx.moveTo(mx - 70, my - 12); cx.lineTo(mx + 70, my - 12);
    cx.moveTo(mx - 34, my - 86); cx.lineTo(mx - 34, my - 58);
    cx.moveTo(mx + 34, my - 86); cx.lineTo(mx + 34, my - 58);
    cx.stroke();
    cx.fillStyle = '#FFB547';
    cx.beginPath(); cx.arc(mx + 28, my + 30, 14, 0, Math.PI * 2); cx.fill();
  },
  water(cx, mx, my) {
    cx.fillStyle = '#7CC4FF';
    cx.beginPath();
    cx.moveTo(mx, my - 86);
    cx.bezierCurveTo(mx + 26, my - 46, mx + 66, my - 6, mx + 66, my + 26);
    cx.arc(mx, my + 26, 66, 0, Math.PI);
    cx.bezierCurveTo(mx - 66, my - 6, mx - 26, my - 46, mx, my - 86);
    cx.fill();
  },
  // A cloud with falling drops: weather to dress for.
  weather(cx, mx, my, n) {
    cx.save(); cx.translate(mx, my); cx.scale(1.6, 1.6); cx.translate(-mx, -my);
    cx.fillStyle = WHITE;
    cx.beginPath();
    cx.arc(mx - 40, my - 10, 34, Math.PI * 0.5, Math.PI * 1.5);
    cx.arc(mx - 4, my - 38, 44, Math.PI, Math.PI * 2);
    cx.arc(mx + 44, my - 8, 32, Math.PI * 1.5, Math.PI * 0.5);
    cx.closePath();
    cx.fill();
    cx.fillStyle = '#7CC8FF';
    for (let i = 0; i < 3; i++) {
      const fall = ((n * 1.2 + i * 0.33) % 1) * 46;
      cx.beginPath(); cx.arc(mx - 34 + i * 34, my + 44 + fall, 9, 0, Math.PI * 2); cx.fill();
    }
    cx.fillStyle = WHITE;
    cx.restore();
  },
  // A battery running low: please plug me in.
  battery(cx, mx, my, n) {
    cx.save(); cx.translate(mx, my); cx.scale(1.6, 1.6); cx.translate(-mx, -my);
    cx.lineWidth = 14;
    roundRect(cx, mx - 78, my - 40, 140, 80, 16); cx.stroke();
    roundRect(cx, mx + 68, my - 16, 14, 32, 5); cx.fill();
    cx.globalAlpha = 0.55 + 0.45 * Math.sin(n * 9);
    cx.fillStyle = '#FF6B5E';
    roundRect(cx, mx - 64, my - 26, 26, 52, 6); cx.fill();
    cx.globalAlpha = 1;
    cx.fillStyle = WHITE;
    cx.restore();
  },
  // A rising sun: the day's briefing.
  briefing(cx, mx, my, n) {
    const y = my + 40;
    cx.lineWidth = 14;
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i / 6) * Math.PI;
      const r1 = 70 + Math.sin(n * 4 + i) * 4;
      cx.beginPath();
      cx.moveTo(mx + Math.cos(a) * r1, y + Math.sin(a) * r1);
      cx.lineTo(mx + Math.cos(a) * (r1 + 26), y + Math.sin(a) * (r1 + 26));
      cx.stroke();
    }
    cx.fillStyle = '#FFB547';
    cx.beginPath(); cx.arc(mx, y, 52, Math.PI, 0); cx.closePath(); cx.fill();
    cx.lineWidth = 12;
    cx.strokeStyle = WHITE;
    cx.beginPath(); cx.moveTo(mx - 110, y + 4); cx.lineTo(mx + 110, y + 4); cx.stroke();
  },
  // A clock: a class or meeting is about to start.
  class(cx, mx, my, n) {
    cx.lineWidth = 16;
    cx.beginPath(); cx.arc(mx, my, 70, 0, Math.PI * 2); cx.stroke();
    const a = -Math.PI / 2 + n * 1.6;
    cx.lineWidth = 14;
    cx.beginPath();
    cx.moveTo(mx + Math.cos(a) * 46, my + Math.sin(a) * 46); cx.lineTo(mx, my); cx.lineTo(mx + 30, my + 12);
    cx.stroke();
    cx.fillStyle = '#FFB547';
    cx.beginPath(); cx.arc(mx, my, 10, 0, Math.PI * 2); cx.fill();
  },
  // A page with an orange flag: something is due.
  due(cx, mx, my) {
    cx.lineWidth = 16;
    cx.beginPath();
    cx.moveTo(mx - 56, my - 80); cx.lineTo(mx + 24, my - 80); cx.lineTo(mx + 56, my - 48);
    cx.lineTo(mx + 56, my + 80); cx.lineTo(mx - 56, my + 80); cx.closePath();
    cx.stroke();
    cx.lineWidth = 12;
    cx.beginPath();
    cx.moveTo(mx - 28, my - 24); cx.lineTo(mx + 28, my - 24);
    cx.moveTo(mx - 28, my + 6); cx.lineTo(mx + 28, my + 6);
    cx.stroke();
    cx.fillStyle = '#FFB547';
    cx.beginPath(); cx.arc(mx + 52, my + 64, 26, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = '#0C0D10';
    cx.fillRect(mx + 48, my + 48, 8, 20);
    cx.fillRect(mx + 48, my + 72, 8, 8);
  },
  // A pull request: two branches joining.
  github(cx, mx, my) {
    cx.lineWidth = 14;
    for (const [x, y] of [[mx - 46, my - 64], [mx - 46, my + 64], [mx + 46, my + 64]]) {
      cx.beginPath(); cx.arc(x, y, 18, 0, Math.PI * 2); cx.stroke();
    }
    cx.beginPath();
    cx.moveTo(mx - 46, my - 46); cx.lineTo(mx - 46, my + 46);
    cx.moveTo(mx + 46, my + 46); cx.lineTo(mx + 46, my - 30);
    cx.quadraticCurveTo(mx + 46, my - 64, mx + 12, my - 64);
    cx.stroke();
    cx.fillStyle = '#7CE0A3';
    cx.beginPath(); cx.moveTo(mx + 2, my - 64); cx.lineTo(mx + 24, my - 82); cx.lineTo(mx + 24, my - 46); cx.closePath(); cx.fill();
  },
  focusdone(cx, mx, my, n, st, H) {
    for (const p of st.confetti) {
      const y = ((n - 1.1) * p.speed + p.phase) % (H + 40) - 20;
      cx.fillStyle = p.color;
      cx.save(); cx.translate(p.x, y); cx.rotate(n * 3 + p.phase);
      cx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      cx.restore();
    }
    cx.strokeStyle = '#7CE0A3';
    cx.lineWidth = 30;
    cx.beginPath(); cx.moveTo(mx - 62, my + 4); cx.lineTo(mx - 18, my + 46); cx.lineTo(mx + 66, my - 50); cx.stroke();
  },
};

function heart(cx, x, y, s) {
  cx.beginPath();
  cx.moveTo(x, y + s * 0.35);
  cx.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.1, x - s * 0.5, y + s * 0.3);
  cx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x - s * 0.1, y + s * 0.75, x, y + s);
  cx.bezierCurveTo(x + s * 0.1, y + s * 0.75, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
  cx.bezierCurveTo(x + s * 0.5, y - s * 0.1, x, y, x, y + s * 0.35);
  cx.fill();
}

function arcEye(cx, x, my, up = true) {
  cx.beginPath();
  cx.moveTo(x + 4, my + (up ? 26 : -6));
  cx.quadraticCurveTo(x + EYE_W / 2, up ? my - 58 : my + 46, x + EYE_W - 4, my + (up ? 26 : -6));
  cx.stroke();
}

// Short-lived expressions the behavior layer picks (see behavior.js).
const expressions = {
  // Worried: small eyes under brows raised in the middle, and a drop of sweat.
  worried(cx, { lx, rx, my, now, W }) {
    roundRect(cx, lx + 12, my - 18, EYE_W - 24, 56, 20); cx.fill();
    roundRect(cx, rx + 12, my - 18, EYE_W - 24, 56, 20); cx.fill();
    cx.lineWidth = 14;
    cx.beginPath();
    cx.moveTo(lx - 2, my - 40); cx.lineTo(lx + EYE_W, my - 60);
    cx.moveTo(rx, my - 60); cx.lineTo(rx + EYE_W + 2, my - 40);
    cx.stroke();
    const drip = (now / 1400) % 1;
    cx.fillStyle = '#7CC8FF';
    cx.globalAlpha = 1 - drip * 0.6;
    const x = W - 78;
    const y = my - 54 + drip * 30;
    cx.beginPath();
    cx.moveTo(x, y - 20);
    cx.quadraticCurveTo(x + 14, y, x, y + 12);
    cx.quadraticCurveTo(x - 14, y, x, y - 20);
    cx.fill();
    cx.globalAlpha = 1;
    cx.fillStyle = WHITE;
  },
  // Unimpressed: flat, half-closed eyes under brows that slope down to the middle.
  stern(cx, { lx, rx, my }) {
    roundRect(cx, lx, my - 8, EYE_W, 40, 18); cx.fill();
    roundRect(cx, rx, my - 8, EYE_W, 40, 18); cx.fill();
    cx.lineWidth = 16;
    cx.beginPath();
    cx.moveTo(lx - 4, my - 52); cx.lineTo(lx + EYE_W + 4, my - 30);
    cx.moveTo(rx - 4, my - 30); cx.lineTo(rx + EYE_W + 4, my - 52);
    cx.stroke();
  },
  happy(cx, { lx, rx, my }) {
    cx.lineWidth = 24;
    arcEye(cx, lx, my); arcEye(cx, rx, my);
  },
  wink(cx, { lx, rx, my }) {
    roundRect(cx, rx, my - 46, EYE_W, 92, 24); cx.fill();
    cx.lineWidth = 22;
    cx.beginPath(); cx.moveTo(lx + 6, my + 4); cx.quadraticCurveTo(lx + EYE_W / 2, my + 30, lx + EYE_W - 6, my + 4); cx.stroke();
  },
  surprised(cx, { lx, rx, my }) {
    for (const x of [lx - 6, rx - 6]) { roundRect(cx, x, my - 62, EYE_W + 12, 124, 32); cx.fill(); }
  },
  curious(cx, { lx, rx, my }) {
    roundRect(cx, lx, my - 34, EYE_W, 68, 24); cx.fill();
    roundRect(cx, rx - 4, my - 56, EYE_W + 8, 112, 28); cx.fill();
  },
  love(cx, { lx, rx, my, now }) {
    cx.fillStyle = '#FF8FAB';
    const s = 96 + Math.sin(now / 130) * 8;
    heart(cx, lx + EYE_W / 2, my - s / 2, s);
    heart(cx, rx + EYE_W / 2, my - s / 2, s);
  },
  hum(cx, { lx, rx, my, now, W, H }) {
    cx.lineWidth = 22;
    arcEye(cx, lx, my + 10, false); arcEye(cx, rx, my + 10, false);
    cx.font = '700 54px -apple-system, system-ui, sans-serif';
    for (let i = 0; i < 2; i++) {
      const p = ((now / 1600) + i * 0.5) % 1;
      cx.globalAlpha = Math.sin(p * Math.PI);
      cx.fillText(i ? '♫' : '♪', W * (0.8 + i * 0.08) + Math.sin(p * 6) * 6, H * (0.42 - p * 0.3));
    }
    cx.globalAlpha = 1;
  },
  yawn(cx, { lx, rx, my }) {
    cx.lineWidth = 20;
    for (const [x, dir] of [[lx, 1], [rx, -1]]) {
      const a = dir > 0 ? x + 10 : x + EYE_W - 10, b = dir > 0 ? x + EYE_W - 10 : x + 10;
      cx.beginPath(); cx.moveTo(a, my - 24); cx.lineTo(b, my); cx.lineTo(a, my + 24); cx.stroke();
    }
  },
  dizzy(cx, { lx, rx, my, now }) {
    cx.lineWidth = 15;
    for (const x of [lx, rx]) {
      const c = x + EYE_W / 2;
      cx.beginPath();
      for (let k = 0; k <= 60; k++) {
        const a = k / 60 * Math.PI * 4 + now / 90;
        const r = 6 + k * 0.72;
        const px = c + Math.cos(a) * r, py = my + Math.sin(a) * r;
        if (k) cx.lineTo(px, py); else cx.moveTo(px, py);
      }
      cx.stroke();
    }
  },
};

/**
 * Draws Bit's face screen for one frame.
 *
 * Given: the face canvas, Bit's state, the time and `n`, the seconds since a
 * notification started (or -1 when there is none).
 * Approach: during the first second of a notification show "loading" dots,
 * then the notification's icon; otherwise draw the eyes for the current mood.
 * The eyes are offset toward the cursor.
 */
export function drawFace(face, st, now, n) {
  const { canvas, texture } = face;
  const cx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const bg = cx.createRadialGradient(W * 0.45, H * 0.6, 10, W * 0.5, H * 0.5, W * 0.7);
  bg.addColorStop(0, '#24282E');
  bg.addColorStop(1, '#0C0D10');
  cx.fillStyle = bg;
  cx.fillRect(0, 0, W, H);

  const mx = W / 2 + st.eyeX * 34;
  const my = H / 2 + st.eyeY * 20;
  const lx = mx - 128, rx = mx + 50;
  const icon = n >= 1.1 ? st.notice : null;
  cx.lineCap = 'round';
  cx.lineJoin = 'round';
  cx.fillStyle = WHITE;
  cx.strokeStyle = WHITE;

  if (st.thinking && n < 0) {
    // Thinking: three dots that brighten one after another.
    for (let i = 0; i < 3; i++) {
      cx.globalAlpha = 0.35 + 0.65 * Math.max(0, Math.sin(now / 260 - i * 0.9));
      cx.beginPath();
      cx.arc(W / 2 + (i - 1) * 60, H / 2 + 6, 15, 0, Math.PI * 2);
      cx.fill();
    }
    cx.globalAlpha = 1;
  } else if (n >= 0 && n < 1.1) {
    for (let i = 0; i < 3; i++) {
      cx.beginPath();
      cx.arc(W / 2 + (i - 1) * 64, H / 2 + 10 - Math.abs(Math.sin(n * 7 - i * 0.8)) * 30, 17, 0, Math.PI * 2);
      cx.fill();
    }
  } else if (icon && icons[icon]) {
    icons[icon](cx, mx, my, n, st, H);
  } else if (st.face && expressions[st.face]) {
    expressions[st.face](cx, { lx, rx, my, now, W, H });
  } else if (icon === 'stretch' || st.mood === 'happy') {
    cx.lineWidth = 24;
    for (const x of [lx, rx]) {
      cx.beginPath(); cx.moveTo(x + 4, my + 26); cx.quadraticCurveTo(x + EYE_W / 2, my - 58, x + EYE_W - 4, my + 26); cx.stroke();
    }
  } else if (st.mood === 'sleepy') {
    for (const x of [lx, rx]) { roundRect(cx, x, my + 8, EYE_W, 20, 10); cx.fill(); }
    cx.globalAlpha = 0.55 + 0.45 * Math.sin(now / 500);
    cx.font = '800 54px -apple-system, system-ui, sans-serif';
    cx.fillText('z', W * 0.78, H * 0.3);
    cx.globalAlpha = 1;
  } else if (st.mood === 'drowsy') {
    // Heavy lids: the top half of each eye is gone.
    const h = 44 * (1 - st.blink * 0.85);
    for (const x of [lx, rx]) { roundRect(cx, x, my + 6, EYE_W, h, Math.min(20, h / 2)); cx.fill(); }
  } else if (st.mood === 'focus') {
    for (const x of [lx, rx]) { roundRect(cx, x, my - 14, EYE_W, 32, 16); cx.fill(); }
    const left = Math.max(0, st.focusUntil - Date.now());
    const label = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    cx.font = '700 40px -apple-system, system-ui, sans-serif';
    cx.textAlign = 'center';
    cx.globalAlpha = 0.75;
    cx.fillText(label, W / 2, H - 30);
    cx.globalAlpha = 1;
    cx.textAlign = 'start';
  } else {
    const h = 92 * (1 - st.blink * 0.85);
    for (const x of [lx, rx]) { roundRect(cx, x, my - h / 2, EYE_W, h, Math.min(24, h / 2)); cx.fill(); }
    // While peeking, the white dot beside his head is the only signal.
    if (st.mood === 'alert' && !st.peek) {
      cx.globalAlpha = 0.6 + 0.4 * Math.sin(now / 160);
      cx.fillStyle = '#FFB547';
      roundRect(cx, W - 66, 34, 18, 62, 9); cx.fill();
      cx.beginPath(); cx.arc(W - 57, 116, 11, 0, Math.PI * 2); cx.fill();
      cx.globalAlpha = 1;
    }
  }
  // Listening or speaking: a little equalizer under his eyes.
  if ((st.listening || st.speaking) && !st.thinking) {
    for (let i = 0; i < 5; i++) {
      const wave = 0.5 + 0.5 * Math.sin(now / 110 + i * 1.3);
      const amount = st.listening ? 0.15 + st.level * (0.55 + 0.45 * wave) : 0.25 + 0.75 * wave * (0.6 + 0.4 * Math.sin(now / 370));
      const h = 14 + amount * 62;
      roundRect(cx, W / 2 - 86 + i * 36, H - 46 - h / 2, 22, h, 11);
      cx.fillStyle = st.listening ? '#FF8A7A' : WHITE;
      cx.fill();
    }
    cx.fillStyle = WHITE;
  }
  // Music playing: a small note drifts up in the corner, whatever his eyes do.
  if (st.vibe > 0.3 && n < 0 && !st.thinking) {
    const p = (now / 1900) % 1;
    cx.font = '700 64px -apple-system, system-ui, sans-serif';
    cx.fillStyle = WHITE;
    cx.globalAlpha = Math.sin(p * Math.PI) * st.vibe * 0.9;
    cx.fillText(p < 0.5 ? '♪' : '♫', W - 84 + Math.sin(p * 7) * 6, H * (0.55 - p * 0.36));
    cx.globalAlpha = 1;
  }
  texture.needsUpdate = true;
}
