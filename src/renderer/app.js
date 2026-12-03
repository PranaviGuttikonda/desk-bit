import * as THREE from '../../node_modules/three/build/three.module.js';
import { createBit } from './bit/model.js';
import { Animator } from './bit/animator.js';
import { Behavior } from './bit/behavior.js';

const api = window.bit;
const $ = (id) => document.getElementById(id);
const stage = $('stage');

/* ---------- 3D scene ---------- */

const parts = createBit();
const { scene, camera } = parts;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
stage.prepend(renderer.domElement);

const animator = new Animator(parts, { reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
const behavior = new Behavior(animator);

let mode = 'home';
let ducking = false;

/**
 * Given: the stage size and Bit's spot.
 * Approach: the usual framing leaves air above Bit for the speech bubble.
 * Peeking frames only the top of his head, so with the window on the bottom
 * edge of the screen he looks like he is peeking over it.
 */
function resize() {
  const canvas = renderer.domElement;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (mode === 'peek') {
    camera.position.set(0, 1.9, 3.3);
    camera.lookAt(0, 1.76, 0);
  } else {
    camera.position.set(0, 2.2, 8.2);
    camera.lookAt(0, 2.02, 0);
  }
  camera.updateProjectionMatrix();
}

function setMode(next) {
  mode = next;
  document.body.classList.toggle('peek', mode === 'peek');
  animator.setPeek(mode === 'peek');
  if (mode === 'peek' && panelOpen) setPanel(false);
  if (mode !== 'peek') setPeekOpen(false);
  resize();
}
new ResizeObserver(resize).observe(renderer.domElement);
resize();

/**
 * Given: the canvas size.
 * Approach: a clip path that keeps everything above a jagged line about 10px
 * up from the bottom (his feet line). The line is a fixed run of rocky bumps
 * and dips from a small seeded generator, so it never shimmers.
 */
let wasClipping = false;
let ledgeCache = '';
function rockyLedge() {
  const canvas = renderer.domElement;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const key = `${w}x${h}`;
  if (ledgeCache.startsWith(key)) return ledgeCache.slice(key.length + 1);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const points = ['0px 0px', `${w}px 0px`];
  for (let x = w; x > 0; x -= 6 + rand() * 10) {
    const rock = 10 + (rand() - 0.35) * 9;
    points.push(`${x.toFixed(1)}px ${(h - rock).toFixed(1)}px`);
  }
  points.push(`0px ${(h - 10).toFixed(1)}px`);
  const path = `polygon(${points.join(', ')})`;
  ledgeCache = `${key}|${path}`;
  return path;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  animator.update(now, dt);
  document.documentElement.style.setProperty('--presence', animator.presence.toFixed(3));
  document.documentElement.style.setProperty('--fade', animator.fade.toFixed(3));
  const clipping = animator.clip > 0 && mode !== 'peek';
  if (clipping !== wasClipping) {
    renderer.domElement.style.clipPath = clipping ? rockyLedge() : 'none';
    wasClipping = clipping;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- state from the main process ---------- */

let state = { reminders: [], settings: {}, focusUntil: 0, pending: null };
const KIND_LABEL = { reminder: 'Reminder', water: 'Break', stretch: 'Break', focusdone: 'Focus' };

// Focus and alerts come from the main process; everything else is Bit's own
// behavior (sleepiness, reactions, idle acts) in behavior.js.
function moodFor(s) {
  if (s.focusUntil > Date.now()) return 'focus';
  if (s.pending) return 'alert';
  return 'idle';
}

function applyState(s) {
  state = s;
  animator.setFocusUntil(s.focusUntil);
  behavior.tick(moodFor(s));

  const headphones = s.settings.headphones !== false;
  parts.headphones.visible = headphones;
  parts.earL.visible = parts.earR.visible = !headphones;
  behavior.headphones = headphones;
  $('sWater').checked = Boolean(s.settings.water);
  $('sStretch').checked = Boolean(s.settings.stretch);
  $('sHeadphones').checked = headphones;
  $('sAutoHide').checked = Boolean(s.settings.autoHide);
  $('sPerch').checked = s.settings.perch !== false;
  $('sPeek').checked = s.settings.peek !== false;

  const focusing = s.focusUntil > Date.now();
  $('focusBtn').textContent = focusing ? 'Stop focus' : 'Start focus';
  $('focusStatus').textContent = focusing ? `Focusing until ${formatTime(s.focusUntil)}` : '';
  $('focusChips').hidden = focusing;

  const bubble = $('bubble');
  bubble.classList.toggle('on', Boolean(s.pending));
  document.body.classList.toggle('has-alert', Boolean(s.pending));
  if (!s.pending) setPeekOpen(false);
  if (s.pending) {
    $('bubbleKind').textContent = KIND_LABEL[s.pending.kind] || 'Bit';
    $('bubbleText').textContent = s.pending.text;
    $('bubbleSnooze').hidden = s.pending.kind === 'focusdone';
  }
  renderList();
}

const formatTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function formatWhen(ms) {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? `Today ${formatTime(ms)}` : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${formatTime(ms)}`;
}

function renderList() {
  const ul = $('list');
  ul.replaceChildren();
  if (!state.reminders.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Nothing coming up';
    ul.append(li);
    return;
  }
  for (const r of state.reminders) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.className = 'info';
    const text = document.createElement('span');
    text.className = 'text';
    text.textContent = r.text;
    const when = document.createElement('span');
    when.className = 'when';
    const repeat = r.repeat === 'daily' ? ' · every day' : r.repeat === 'weekdays' ? ' · weekdays' : '';
    when.textContent = formatWhen(r.snooze || r.at) + repeat;
    info.append(text, when);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete ${r.text}`);
    remove.addEventListener('click', () => api.removeReminder(r.id));
    li.append(info, remove);
    ul.append(li);
  }
}

api.onState(applyState);
api.onAlert((alert) => animator.notify(alert.kind));
api.onCursor(({ dx, dy }) => {
  animator.look(dx / 500, dy / 350);
  // Peeking: duck out of the way when the cursor comes close (video controls live down there).
  // Not while something is waiting: then you need to be able to click him.
  // Duck under 130px, come back past 200px, so he doesn't bob at the boundary.
  if (mode === 'peek') {
    const dist = Math.hypot(dx, dy);
    if (state.pending || dist > 200) ducking = false;
    else if (dist < 130) ducking = true;
    animator.setDuck(ducking);
  }
  behavior.onCursor(dx, dy);
});
api.onMode(setMode);
api.onOpenPanel(() => setPanel(true));
api.onPanelSide((side) => document.body.classList.toggle('side-left', side === 'left'));
api.onPresence(({ visible, wave }) => animator.setPresence(visible, { wave: wave !== false }));
api.getState().then((s) => { applyState(s); if (s.mode) setMode(s.mode); });
setInterval(() => behavior.tick(moodFor(state)), 250);

/* ---------- full-screen peek ---------- */

let peekOpen = false;

/** Shows or tucks away the whole message above a peeking Bit. */
function setPeekOpen(open) {
  if (open === peekOpen) return;
  peekOpen = open;
  document.body.classList.toggle('expanded', open);
  api.openPeek(open);
  setInteractive(open);
}

/* ---------- panel ---------- */

let panelOpen = false;
let whenChoice = '1h';
let focusMinutes = 25;
const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function pressOnly(group, button) {
  for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
}

/**
 * Given: a chip choice.
 * Approach: turn it into a time. "Tonight 9 PM" becomes tomorrow evening
 * once 9 PM has passed; "Custom" reads the date picker.
 */
function whenFor(choice) {
  const now = new Date();
  const at = new Date(now);
  if (choice === '15m') return now.getTime() + 15 * 60 * 1000;
  if (choice === '1h') return now.getTime() + 60 * 60 * 1000;
  if (choice === 'evening') {
    at.setHours(21, 0, 0, 0);
    if (at <= now) at.setDate(at.getDate() + 1);
    return at.getTime();
  }
  if (choice === 'morning') {
    at.setDate(at.getDate() + 1);
    at.setHours(9, 0, 0, 0);
    return at.getTime();
  }
  return new Date($('rWhen').value).getTime();
}

function resetForm() {
  $('rText').value = '';
  $('rRepeat').value = 'once';
  $('rWhen').value = toLocalInput(new Date(Date.now() + 60 * 60 * 1000));
  $('eveningChip').textContent = new Date().getHours() >= 21 ? 'Tomorrow 9 PM' : 'Tonight 9 PM';
  whenChoice = '1h';
  pressOnly($('whenChips'), $('whenChips').querySelector('[data-when="1h"]'));
  $('custom').hidden = true;
}

function showTab(name) {
  for (const b of document.querySelectorAll('.tabs [role="tab"]')) {
    const on = b.dataset.tab === name;
    b.setAttribute('aria-selected', String(on));
    $(`tab-${b.dataset.tab}`).hidden = !on;
  }
  if (name === 'remind') setTimeout(() => $('rText').focus(), 30);
}

function setPanel(open) {
  panelOpen = open;
  document.body.classList.toggle('open', open);
  if (!open) document.body.classList.remove('side-left');
  api.setPanel(open);
  setInteractive(open);
  if (open) {
    resetForm();
    showTab('remind');
  }
}

$('fab').addEventListener('click', () => setPanel(!panelOpen));
$('closePanel').addEventListener('click', () => setPanel(false));
window.addEventListener('blur', () => { if (panelOpen) setPanel(false); if (peekOpen) setPeekOpen(false); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOpen) setPanel(false); });
for (const b of document.querySelectorAll('.tabs [role="tab"]')) b.addEventListener('click', () => showTab(b.dataset.tab));

$('whenChips').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  whenChoice = b.dataset.when;
  pressOnly($('whenChips'), b);
  $('custom').hidden = whenChoice !== 'custom';
  if (whenChoice !== 'custom') $('rRepeat').value = 'once';
});

$('addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('rText').value.trim();
  const at = whenFor(whenChoice);
  if (!text || !Number.isFinite(at)) return;
  api.addReminder({ text, at, repeat: whenChoice === 'custom' ? $('rRepeat').value : 'once' });
  resetForm();
  $('rText').focus();
  animator.cheer(1500);
});

$('focusChips').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  focusMinutes = Number(b.dataset.min);
  pressOnly($('focusChips'), b);
});
$('focusBtn').addEventListener('click', () => api.toggleFocus(focusMinutes));
$('sWater').addEventListener('change', (e) => api.setSetting('water', e.target.checked));
$('sStretch').addEventListener('change', (e) => api.setSetting('stretch', e.target.checked));
$('sHeadphones').addEventListener('change', (e) => api.setSetting('headphones', e.target.checked));
$('sAutoHide').addEventListener('change', (e) => api.setSetting('autoHide', e.target.checked));
$('sPerch').addEventListener('change', (e) => api.setSetting('perch', e.target.checked));
$('sPeek').addEventListener('change', (e) => api.setSetting('peek', e.target.checked));

$('bubbleDone').addEventListener('click', () => { api.done(); animator.cheer(); });
$('bubbleSnooze').addEventListener('click', () => api.snooze());

/* ---------- clicks pass through everything except Bit and its controls ---------- */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let interactive = false;

function setInteractive(on) {
  if (on === interactive) return;
  interactive = on;
  api.ignoreMouse(!on);
}

function overBot(x, y) {
  const r = stage.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
  pointer.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObject(parts.bot, true).length > 0;
}

let press = null;

window.addEventListener('mousemove', (e) => {
  if (press && Math.hypot(e.screenX - press.x, e.screenY - press.y) > 4) press.moved = true;
  const onBot = overBot(e.clientX, e.clientY);
  const onControl = Boolean(document.elementFromPoint(e.clientX, e.clientY)?.closest('.hit'));
  document.body.classList.toggle('near', onBot || onControl);
  document.body.classList.toggle('grab', onBot);
  behavior.onHover(onBot);
  if (!press) setInteractive(onBot || onControl);
});

// Press and drag Bit to move it; a press without movement opens the panel.
window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !overBot(e.clientX, e.clientY)) return;
  press = { x: e.screenX, y: e.screenY, moved: false };
  api.dragStart();
});

window.addEventListener('mouseup', () => {
  if (!press) return;
  api.dragEnd();
  if (!press.moved) {
    if (mode === 'peek') {
      if (state.pending) setPeekOpen(!peekOpen);
      else animator.express('happy', 1200);
    } else setPanel(!panelOpen);
  }
  press = null;
});
