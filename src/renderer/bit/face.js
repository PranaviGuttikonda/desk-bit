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

  if (n >= 0 && n < 1.1) {
    for (let i = 0; i < 3; i++) {
      cx.beginPath();
      cx.arc(W / 2 + (i - 1) * 64, H / 2 + 10 - Math.abs(Math.sin(n * 7 - i * 0.8)) * 30, 17, 0, Math.PI * 2);
      cx.fill();
    }
  } else if (icon && icons[icon]) {
    icons[icon](cx, mx, my, n, st, H);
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
    if (st.mood === 'alert') {
      cx.globalAlpha = 0.6 + 0.4 * Math.sin(now / 160);
      cx.fillStyle = '#FFB547';
      roundRect(cx, W - 66, 34, 18, 62, 9); cx.fill();
      cx.beginPath(); cx.arc(W - 57, 116, 11, 0, Math.PI * 2); cx.fill();
      cx.globalAlpha = 1;
    }
  }
  texture.needsUpdate = true;
}
