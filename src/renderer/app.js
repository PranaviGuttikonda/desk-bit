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

let state = { reminders: [], settings: {}, focusUntil: 0, pending: null, feeds: [], upcoming: [], github: {} };
const KIND_LABEL = { reminder: 'Reminder', water: 'Break', stretch: 'Break', focusdone: 'Focus', class: 'Coming up', due: 'Due soon', github: 'GitHub', briefing: 'Today', weather: 'Weather', battery: 'Battery' };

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
  $('sBriefing').checked = s.settings.briefing !== false;
  $('sMusic').checked = s.settings.music !== false;
  $('sCountdownBar').checked = s.settings.countdownInBar !== false;
  $('sSpeak').checked = s.settings.speakAnswers !== false;
  $('sWeather').checked = s.settings.weather !== false;
  $('sBattery').checked = s.settings.battery !== false;
  const w = s.weather;
  const place = w?.place ? `${w.place.name}${w.place.region ? `, ${w.place.region}` : ''}` : '';
  if (document.activeElement !== $('cityText')) $('cityText').value = w?.place?.name || '';
  $('cityStatus').classList.toggle('bad', Boolean(w?.error));
  $('cityStatus').textContent = w?.error || (place ? `${place}${w.now ? `: ${w.now.temp}° now` : ''}` : 'Add your city for weather tips before your first class.');
  animator.setVibing(Boolean(s.music?.playing) && s.settings.music !== false);
  if (s.music?.playing) behavior.keepAwake();
  $('sFocusBuddy').checked = s.settings.focusBuddy !== false;
  $('sClasses').checked = s.settings.classes !== false;
  $('sCanvas').checked = s.settings.canvas !== false;

  const focusing = s.focusUntil > Date.now();
  $('focusBtn').textContent = focusing ? 'Stop focus' : 'Start focus';
  $('focusStatus').textContent = focusing ? `Focusing until ${formatTime(s.focusUntil)}` : '';
  $('focusChips').hidden = focusing;

  const bubble = $('bubble');
  bubble.classList.toggle('on', Boolean(s.pending));
  document.body.classList.toggle('has-alert', Boolean(s.pending));
  if (!s.pending) setPeekOpen(false);
  if (s.pending) {
    $('bubbleKind').textContent = s.pending.label || KIND_LABEL[s.pending.kind] || 'Bit';
    $('bubbleOpen').hidden = !s.pending.url;
    // Three buttons only fit in the bubble with a shorter snooze label.
    $('bubbleSnooze').textContent = s.pending.url ? 'Later' : 'Snooze 10m';
    $('bubbleSnooze').title = 'Remind me again in 10 minutes';
    $('bubbleText').textContent = s.pending.text;
    $('bubbleSnooze').hidden = s.pending.kind === 'focusdone';
  }
  renderList();
  renderCountdowns();
  renderConnect();
  renderAiStatus();
}

const formatTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function formatWhen(ms) {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? `Today ${formatTime(ms)}` : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${formatTime(ms)}`;
}

/**
 * Given: reminders and the next few calendar items.
 * Approach: one list sorted by time; reminders can be deleted, calendar items
 * carry a tag (Class or Due) and open their page when clicked.
 */
function renderList() {
  const ul = $('list');
  ul.replaceChildren();
  const rows = [
    ...state.reminders.map((r) => ({ type: 'reminder', at: r.snooze || r.at, r })),
    ...(state.upcoming || []).map((c) => ({ type: 'calendar', at: c.start, c })),
  ].sort((a, b) => a.at - b.at).slice(0, 10);
  if (!rows.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Nothing coming up';
    ul.append(li);
    return;
  }
  for (const row of rows) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.className = 'info';
    const text = document.createElement('span');
    text.className = 'text';
    const when = document.createElement('span');
    when.className = 'when';
    if (row.type === 'reminder') {
      const r = row.r;
      text.textContent = r.text;
      const repeat = r.repeat === 'daily' ? ' · every day' : r.repeat === 'weekdays' ? ' · weekdays' : '';
      when.textContent = formatWhen(row.at) + repeat;
      info.append(text, when);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Delete ${r.text}`);
      remove.addEventListener('click', () => api.removeReminder(r.id));
      li.append(info, remove);
    } else {
      const c = row.c;
      const tag = document.createElement('span');
      tag.className = `tag ${c.kind}`;
      tag.textContent = c.kind === 'due' ? 'Due' : 'Calendar';
      text.textContent = c.title;
      const now = Date.now();
      if (c.allDay) when.textContent = `${formatWhen(c.start).replace(/ \d.*$/, '')} · all day`;
      else if (c.start <= now && c.kind !== 'due') when.textContent = `Now · until ${formatTime(c.end)}`;
      else when.textContent = formatWhen(c.start) + (c.location ? ` · ${c.location}` : '');
      info.append(tag, text, when);
      li.append(info);
      if (c.url) {
        li.classList.add('link');
        li.title = 'Open';
        li.addEventListener('click', () => api.openLink(c.url));
      }
    }
    ul.append(li);
  }
}

/** Given: feeds and GitHub status. Approach: redraw the Connect tab's list and status lines. */
function renderConnect() {
  const ul = $('feeds');
  ul.replaceChildren();
  for (const f of state.feeds || []) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.className = 'info';
    const name = document.createElement('span');
    name.className = 'text';
    name.textContent = f.name;
    const status = document.createElement('span');
    status.className = 'when';
    if (f.error) { status.textContent = `Could not load: ${f.error}`; status.classList.add('bad'); }
    else status.textContent = f.synced ? `Updated ${formatTime(f.synced)}` : 'Loading…';
    info.append(name, status);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${f.name}`);
    remove.addEventListener('click', () => api.removeFeed(f.id));
    li.append(info, remove);
    ul.append(li);
  }

  const gh = state.github || {};
  const line = $('ghStatus');
  line.classList.toggle('bad', gh.status === 'error');
  line.textContent = gh.status === 'on' ? `Connected as ${gh.login}. Bit tells you about reviews, mentions and CI.`
    : gh.status === 'checking' ? 'Checking token…'
    : gh.status === 'error' ? `${gh.error}.`
    : 'Review requests, mentions and CI results.';
  const connected = Boolean(gh.hasToken);
  $('ghToken').hidden = connected;
  $('ghSave').textContent = connected ? 'Disconnect' : 'Connect';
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
api.onOpenPanel((tab) => { if (!panelOpen) setPanel(true); if (tab) showTab(tab); });
api.onPanelSide((side) => document.body.classList.toggle('side-left', side === 'left'));
api.onPresence(({ visible, wave, token }) => {
  animator.setPresence(visible, { wave: wave !== false });
  // Tell the main process once the starting pose has been drawn, so the
  // window is only made visible after that (see startEntrance in main.js).
  if (token) requestAnimationFrame(() => requestAnimationFrame(() => api.drawn(token)));
});
api.getState().then((s) => { applyState(s); if (s.mode) setMode(s.mode); });
setInterval(() => {
  // Music playing counts as being around: no dozing off mid-song.
  if (state.music?.playing && state.settings.music !== false) behavior.keepAwake();
  behavior.tick(moodFor(state));
}, 250);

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
  if (name === 'ask') setTimeout(() => $('askText').focus(), 30);
}

function setPanel(open) {
  panelOpen = open;
  if (!open) api.quiet();
  document.body.classList.toggle('open', open);
  if (!open) document.body.classList.remove('side-left');
  api.setPanel(open);
  setInteractive(open);
  if (open) {
    resetForm();
    showTab(state.ai?.state === 'ready' ? 'ask' : 'remind');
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
$('sMusic').addEventListener('change', (e) => api.setSetting('music', e.target.checked));
$('sSpeak').addEventListener('change', (e) => api.setSetting('speakAnswers', e.target.checked));
$('sWeather').addEventListener('change', (e) => api.setSetting('weather', e.target.checked));
$('sBattery').addEventListener('change', (e) => api.setSetting('battery', e.target.checked));
$('cityForm').addEventListener('submit', (e) => {
  e.preventDefault();
  $('cityStatus').classList.remove('bad');
  $('cityStatus').textContent = 'Looking it up…';
  api.setCity($('cityText').value);
  $('cityText').blur();
});
$('sBriefing').addEventListener('change', (e) => api.setSetting('briefing', e.target.checked));
$('sFocusBuddy').addEventListener('change', (e) => api.setSetting('focusBuddy', e.target.checked));

/* ---------- countdowns ---------- */

/** Whole days from today to a YYYY-MM-DD date, in local time. */
function daysUntil(date) {
  const [y, m, d] = date.split('-').map(Number);
  const today = new Date();
  return Math.round((new Date(y, m - 1, d) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
}

/** Given: the saved countdowns. Approach: name and date on the left, a big day count on the right. */
function renderCountdowns() {
  const ul = $('countdowns');
  ul.replaceChildren();
  for (const c of state.countdowns || []) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.className = 'info';
    const text = document.createElement('span');
    text.className = 'text';
    text.textContent = c.name;
    const when = document.createElement('span');
    when.className = 'when';
    const [y, m, d] = c.date.split('-').map(Number);
    when.textContent = new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    info.append(text, when);
    const days = daysUntil(c.date);
    const count = document.createElement('span');
    count.className = 'days';
    count.innerHTML = days <= 0 ? 'Today' : `${days}<small>${days === 1 ? 'day' : 'days'}</small>`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${c.name}`);
    remove.addEventListener('click', () => api.removeCountdown(c.id));
    li.append(info, count, remove);
    ul.append(li);
  }
}

$('cdForm').addEventListener('submit', (e) => {
  e.preventDefault();
  api.addCountdown({ name: $('cdName').value, date: $('cdDate').value });
  $('cdName').value = '';
  $('cdDate').value = '';
});
$('sCountdownBar').addEventListener('change', (e) => api.setSetting('countdownInBar', e.target.checked));

/* ---------- focus buddy ---------- */

let toastTimer = null;

// Low battery and not charging: a worried look every so often until it's plugged in.
setInterval(() => {
  if (state.battery?.low && state.settings.battery !== false && !state.pending) animator.express('worried', 3000);
}, 20000);

/** Given: a nudge from the main process. Approach: a stern look, a little head shake and a short line that fades on its own. */
api.onNudge(({ text, face = 'stern' }) => {
  animator.express(face, 3500);
  if (mode !== 'peek') animator.gesture(face === 'stern' ? 'shake' : 'bounce', 900);
  const toast = $('toast');
  toast.textContent = text;
  toast.hidden = !!state.pending;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
});

$('bubbleDone').addEventListener('click', () => { api.done(); animator.cheer(); });
$('bubbleSnooze').addEventListener('click', () => api.snooze());
$('bubbleOpen').addEventListener('click', () => { if (state.pending?.url) api.openLink(state.pending.url); api.done(); });
$('sClasses').addEventListener('change', (e) => api.setSetting('classes', e.target.checked));
$('sCanvas').addEventListener('change', (e) => api.setSetting('canvas', e.target.checked));
$('feedForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = $('feedUrl').value.trim();
  if (!/^(https|webcals?):\/\//i.test(url)) { $('feedUrl').setCustomValidity('Use an https:// or webcal:// link'); $('feedUrl').reportValidity(); return; }
  api.addFeed(url);
  $('feedUrl').value = '';
});
$('feedUrl').addEventListener('input', () => $('feedUrl').setCustomValidity(''));
$('ghForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.github?.hasToken) { api.setGithubToken(''); return; }
  const token = $('ghToken').value.trim();
  if (!token) return;
  api.setGithubToken(token);
  $('ghToken').value = '';
});
$('ghNew').addEventListener('click', (e) => { e.preventDefault(); api.openLink(e.currentTarget.href); });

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
      else { animator.express('happy', 1200); api.summon(); }
    } else setPanel(!panelOpen);
  }
  press = null;
});

/* ---------- ask ---------- */

const chat = [];
const byId = new Map();
let asking = null;

/** Given: the assistant status. Approach: explain what to do when it can't answer. */
function renderAiStatus() {
  const ai = state.ai || {};
  const ready = ai.state === 'ready';
  $('aiStatus').hidden = ready || ai.state === 'checking';
  $('aiStatus').textContent = ai.reason || '';
  $('askText').disabled = !ready;
  $('askSend').disabled = !ready || Boolean(asking);
  for (const b of $('aiIdeas').children) b.disabled = !ready;
}

/** Redraws the conversation and keeps the newest message in view. */
function renderChat() {
  const log = $('chatLog');
  log.replaceChildren(...chat.map((m) => {
    const div = document.createElement('div');
    div.className = `msg ${m.role}${m.pending ? ' pending' : ''}${m.error ? ' error' : ''}`;
    div.textContent = m.text;
    for (const note of m.did || []) {
      const did = document.createElement('span');
      did.className = 'did';
      did.textContent = `✓ ${note}`;
      div.append(did);
    }
    return div;
  }));
  $('aiIdeas').hidden = chat.length > 0;
  $('newChat').hidden = chat.length === 0;
  log.lastElementChild?.scrollIntoView({ block: 'end' });
}

/**
 * Given: a question.
 * Approach: show it right away with a placeholder answer, let Bit "think" on
 * his screen, and fill the answer in as it streams back.
 */
async function ask(text, { spoken = false } = {}) {
  const question = text.trim();
  if (!question || asking) return;
  chat.push({ role: 'user', text: question });
  const reply = { role: 'bit', text: 'Thinking…', pending: true, did: [], spoken };
  chat.push(reply);
  asking = reply;
  renderChat();
  renderAiStatus();
  animator.setThinking(true);
  const res = await api.ask(question);
  if (res?.text) finish(reply, res.text);
  else if (res?.id) byId.set(res.id, reply);
  else finish(reply, 'Something went wrong. Try again?', true);
}

function finish(reply, text, error = false) {
  if (text != null) reply.text = text;
  reply.pending = false;
  reply.error = error;
  if (asking === reply) asking = null;
  animator.setThinking(false);
  if (!error) animator.express('happy', 1200);
  // Asked out loud, answered out loud.
  if (reply.spoken && !error) api.speak(reply.text);
  renderChat();
  renderAiStatus();
}

/* ---------- voice ---------- */

const PLACEHOLDER = 'Ask Bit anything…';

/**
 * Given: messages about listening and speaking from the main process.
 * Approach: show what Bit hears in the box as you talk, light up the mic
 * button, and give him a listening face; when you stop, ask the question.
 */
api.onVoice((msg) => {
  const box = $('askText');
  switch (msg.type) {
    case 'listening':
      box.value = '';
      box.placeholder = 'Listening…';
      $('askMic').classList.add('on');
      animator.setListening(true);
      break;
    case 'level':
      animator.setLevel(msg.value);
      break;
    case 'heard':
      box.value = msg.text;
      if (!msg.final) break;
      $('askMic').classList.remove('on');
      animator.setListening(false);
      box.placeholder = msg.text ? PLACEHOLDER : "Didn't catch that. Try again?";
      if (msg.text) { box.value = ''; ask(msg.text, { spoken: true }); }
      break;
    case 'listenError':
      $('askMic').classList.remove('on');
      animator.setListening(false);
      box.placeholder = PLACEHOLDER;
      chat.push({ role: 'bit', text: msg.message, error: true });
      renderChat();
      break;
    case 'speaking':
      animator.setSpeaking(true);
      break;
    case 'spoken':
      animator.setSpeaking(false);
      break;
    default:
  }
});

$('askMic').addEventListener('click', () => api.talk());

api.onAI((msg) => {
  const reply = byId.get(msg.id);
  if (!reply) return;
  if (msg.did) { reply.did.push(msg.did); renderChat(); return; }
  if (msg.error) { finish(reply, msg.error, true); return; }
  if (msg.text) { reply.text = msg.text; reply.pending = false; }
  if (msg.done) finish(reply, msg.text || reply.text);
  else renderChat();
});

$('askForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('askText').value;
  $('askText').value = '';
  ask(text);
});
for (const b of $('aiIdeas').children) b.addEventListener('click', () => ask(b.textContent));
$('newChat').addEventListener('click', () => {
  chat.length = 0;
  byId.clear();
  api.resetChat();
  renderChat();
  $('askText').focus();
});
renderChat();
