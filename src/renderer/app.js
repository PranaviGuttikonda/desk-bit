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

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.position.set(0, 2.2, 8.2);
  camera.lookAt(0, 2.02, 0);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  animator.update(now, dt);
  document.documentElement.style.setProperty('--presence', animator.presence.toFixed(3));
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

  const focusing = s.focusUntil > Date.now();
  $('focusBtn').textContent = focusing ? 'Stop focus' : 'Start 25-min focus';
  $('focusStatus').textContent = focusing ? `Ends at ${formatTime(s.focusUntil)}` : '';

  const bubble = $('bubble');
  bubble.classList.toggle('on', Boolean(s.pending));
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
    li.textContent = 'Nothing yet. Add one above.';
    ul.append(li);
    return;
  }
  for (const r of state.reminders) {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.className = 'text';
    text.textContent = r.text;
    const when = document.createElement('span');
    when.className = 'when';
    const repeat = r.repeat === 'daily' ? ' · daily' : r.repeat === 'weekdays' ? ' · weekdays' : '';
    when.textContent = formatWhen(r.snooze || r.at) + repeat;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete ${r.text}`);
    remove.addEventListener('click', () => api.removeReminder(r.id));
    li.append(text, when, remove);
    ul.append(li);
  }
}

api.onState(applyState);
api.onAlert((alert) => animator.notify(alert.kind));
api.onCursor(({ dx, dy }) => {
  animator.look(dx / 500, dy / 350);
  behavior.onCursor(dx, dy);
});
api.onOpenPanel(() => setPanel(true));
api.onPresence(({ visible }) => animator.setPresence(visible));
api.getState().then(applyState);
setInterval(() => behavior.tick(moodFor(state)), 250);

/* ---------- panel ---------- */

let panelOpen = false;
const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function resetForm() {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  $('rWhen').value = toLocalInput(d);
  $('rText').value = '';
  $('rRepeat').value = 'once';
}

function setPanel(open) {
  panelOpen = open;
  document.body.classList.toggle('open', open);
  api.setPanel(open);
  setInteractive(open);
  if (open) {
    resetForm();
    setTimeout(() => $('rText').focus(), 60);
  }
}

$('fab').addEventListener('click', () => setPanel(!panelOpen));
$('closePanel').addEventListener('click', () => setPanel(false));
window.addEventListener('blur', () => { if (panelOpen) setPanel(false); });

$('addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('rText').value.trim();
  const at = new Date($('rWhen').value).getTime();
  if (!text || !Number.isFinite(at)) return;
  api.addReminder({ text, at, repeat: $('rRepeat').value });
  resetForm();
  animator.cheer(1500);
});

$('focusBtn').addEventListener('click', () => api.toggleFocus());
$('sWater').addEventListener('change', (e) => api.setSetting('water', e.target.checked));
$('sStretch').addEventListener('change', (e) => api.setSetting('stretch', e.target.checked));
$('sHeadphones').addEventListener('change', (e) => api.setSetting('headphones', e.target.checked));
$('sAutoHide').addEventListener('change', (e) => api.setSetting('autoHide', e.target.checked));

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
  if (!panelOpen && !press) setInteractive(onBot || onControl);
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
  if (!press.moved) setPanel(!panelOpen);
  press = null;
});
