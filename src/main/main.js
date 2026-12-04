const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, screen, nativeImage, shell, safeStorage, globalShortcut, powerMonitor } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { Scheduler } = require('./scheduler');
const { Connections } = require('./connections');
const { distraction, nudgeText, briefing, dayKey } = require('./buddy');
const { MusicWatcher } = require('./music');
const { isWatching, readAssertions } = require('./video');
const { Assistant, describeSchedule, helperCandidates, quickAnswer } = require('./assistant');
const { FullscreenWatcher, SETTINGS_URL } = require('./fullscreen');

const PET = { width: 200, height: 250 };
const PEEK = { width: 170, height: 120 };
const PEEK_OPEN = { width: 260, height: 250 };
const PANEL = { width: 340, height: 610 };
// Bit's feet are this far above the bottom of his window.
const FEET = 10;
const SELF = ['Electron', 'Bit'];
const ASSETS = path.join(__dirname, '../../assets');

let win = null;
let tray = null;
let store = null;
let scheduler = null;
let connections = null;
let assistant = null;
let dragTimer = null;
let panelOpen = false;
let hideTimer = null;
let fullscreen = null;
let hiddenByUser = false;
let leaving = false;
let leaveTimer = null;
const LEAVE_MS = 1000;
const QUIET_LEAVE_MS = 850;
const PEEK_LEAVE_MS = 850;
// Where Bit is: 'home' (his corner), 'perch' (on the front window) or 'peek'
// (peeking over the bottom edge of a full-screen app).
let mode = 'home';
let moving = false;
let tween = null;
let perchPausedUntil = 0;
let lastWindow = null;
// Full screen: Bit keeps peeking over the bottom edge, unless a video is
// playing; then he stays away, except to show a waiting reminder or to give a
// focus nudge. `peekUntil` is when such a short look ends.
let peekUntil = 0;
let watching = false;
let videoCheck = 0;
let peekOpen = false;
let peekTimer = null;
// Summoned: the shortcut (or a click while he peeks) brings Bit all the way
// up with the Ask tab open, even over a full-screen app, until the panel closes.
let summoned = false;
const SUMMON_KEY = 'Alt+Shift+B';
const NUDGE_EVERY = 2 * 60 * 1000;
let lastNudge = 0;
let nudges = 0;
let lastDistraction = null;
const music = new MusicWatcher();
let lastCursor = null;

/**
 * Given: a request to show or hide Bit.
 * Approach: the window itself appears or disappears instantly, so the page
 * plays the motion. Showing: show the window, then let Bit pop up out of the
 * ground. Hiding: let Bit duck and sink first, then hide the window. A show
 * that arrives mid-exit cancels the exit.
 */
function appear({ focus = false } = {}) {
  // Mid-move, the move itself decides whether he comes back up.
  if (moving) return;
  clearTimeout(leaveTimer);
  const wasHidden = !win.isVisible() || leaving;
  leaving = false;
  if (!win.isVisible()) (focus ? win.show() : win.showInactive());
  else if (focus) win.focus();
  if (wasHidden) send('presence', { visible: true });
}

function vanish() {
  if (!win.isVisible() || leaving || moving) return;
  leaving = true;
  // Ducking out of a full-screen video is not a goodbye either.
  const wave = mode !== 'peek';
  send('presence', { visible: false, wave });
  leaveTimer = setTimeout(() => {
    leaving = false;
    win.hide();
    updateTray();
  }, wave ? LEAVE_MS : mode === 'peek' ? PEEK_LEAVE_MS : QUIET_LEAVE_MS);
}

if (!app.requestSingleInstanceLock()) app.quit();

/**
 * Given: the saved bottom-right corner of the window, if any.
 * Approach: start in the bottom-right corner of the main screen the first time,
 * then remember where the person dragged Bit to. Anchoring on the bottom-right
 * corner keeps Bit in place when the panel makes the window bigger.
 */
function startBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const saved = store.get('corner');
  const right = saved ? saved.right : workArea.x + workArea.width - 16;
  // His feet stand right on the bottom of the usable screen (the top of the Dock).
  const bottom = saved ? saved.bottom : workArea.y + workArea.height + FEET;
  return { x: right - PET.width, y: bottom - PET.height, ...PET };
}

function saveAnchor() {
  const b = win.getBounds();
  store.set('corner', { right: b.x + b.width, bottom: b.y + b.height });
}

function createWindow() {
  win = new BrowserWindow({
    ...startBounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  // Follow you to every Space, full-screen ones too (Bit peeks there).
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks pass through the empty parts of the window; the renderer turns
  // this off while the pointer is over Bit or one of its controls.
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.once('ready-to-show', () => { if (!autoHide() && !fullscreen?.active) appear(); });
  win.on('closed', () => { win = null; });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/**
 * Given: the global cursor and the pet window.
 * Approach: send the cursor offset from Bit's head about 20 times a second so
 * its eyes and head can follow the cursor anywhere on screen.
 */
function trackCursor() {
  setInterval(() => {
    if (!win || dragTimer) return;
    const c = screen.getCursorScreenPoint();
    const b = win.getBounds();
    lastCursor = c;
    const left = panelOpen && store.get('panelSide') === 'left';
    const centerX = mode === 'peek' ? b.x + b.width - PEEK.width / 2 : left ? b.x + PET.width / 2 : b.x + b.width - PET.width / 2;
    const headY = mode === 'peek' ? b.y + b.height - 45 : b.y + b.height - 130;
    send('cursor', { dx: c.x - centerX, dy: c.y - headY });
  }, 50);
}

const autoHide = () => Boolean(store.get('settings').autoHide);
const setting = (key, fallback) => (store.get('settings')[key] ?? fallback);

/**
 * Given: what the front window is doing.
 * Approach: pick Bit's spot. A full-screen app gets the peek spot, where only
 * his head shows over the bottom edge of the screen (or nothing, if peeking
 * is off). Otherwise, with perching on,
 * Bit sits on the front window's top edge near its right corner, as long as
 * the window is big enough and there is room above it. Anything else is home.
 * Returns null when the front app is Bit itself, which changes nothing.
 */
function spotFor(info) {
  if (info && SELF.includes(info.app)) return null;
  const home = { mode: 'home', bounds: startBounds() };
  if (fullscreen?.active) {
    const wb = info?.bounds;
    const display = wb ? screen.getDisplayMatching({ x: wb.x, y: wb.y, width: wb.w, height: wb.h }) : screen.getPrimaryDisplay();
    const { x, y, width, height } = display.bounds;
    const right = x + width - 200;
    // Summoned over a full-screen app, he stands on the bottom edge where he peeks.
    if (summoned) return { mode: 'home', bounds: { x: right - PET.width, y: y + height - PET.height + FEET, ...PET } };
    if (!setting('peek', true)) return home;
    return { mode: 'peek', bounds: { x: right - PEEK.width, y: y + height - PEEK.height, ...PEEK } };
  }
  const wb = info?.bounds;
  if (!setting('perch', true) || !wb || Date.now() < perchPausedUntil || wb.w < 320 || wb.h < 200) return home;
  const { workArea } = screen.getDisplayMatching({ x: wb.x, y: wb.y, width: wb.w, height: wb.h });
  const y = wb.y - PET.height + FEET;
  if (y < workArea.y) return home;
  const x = Math.min(Math.max(wb.x + wb.w - PET.width - 40, workArea.x), workArea.x + workArea.width - PET.width);
  return { mode: 'perch', bounds: { x, y, ...PET } };
}

function setMode(next) {
  if (next === mode) return;
  mode = next;
  send('mode', mode);
}

/**
 * Given: Bit's next spot.
 * Approach: small moves on the same kind of spot (a window being dragged)
 * glide there. Anything bigger, or a change of spot, is a hop: Bit waves and
 * hops out of view, the window jumps, and he peeks back up and hops in.
 */
function moveTo(spot) {
  if (!spot || !win || panelOpen || peekOpen || dragTimer || moving) return;
  const b = win.getBounds();
  const t = spot.bounds;
  const far = Math.hypot(t.x - b.x, t.y - b.y);
  if (spot.mode === mode && far < 3 && t.height === b.height) return;
  if (!win.isVisible() || leaving) {
    win.setBounds(t);
    setMode(spot.mode);
    return;
  }
  if (spot.mode === mode && far < 500) {
    glide(t);
    return;
  }
  // Switching spots is not a goodbye: Bit ducks out quietly and climbs back up.
  // Things can change during the duck (full screen on and off again), so the
  // landing spot and whether to show him are decided when it ends.
  moving = true;
  send('presence', { visible: false, wave: false });
  setTimeout(() => {
    moving = false;
    if (!win) return;
    const now = spotFor(lastWindow) || spot;
    win.setBounds(now.bounds);
    setMode(now.mode);
    if (shouldShow()) send('presence', { visible: true });
    else { win.hide(); updateTray(); }
    syncVisibility();
  }, QUIET_LEAVE_MS);
}

/** Whether Bit should be on screen right now (the same rules as syncVisibility, without the delays). */
function shouldShow() {
  if (summoned) return true;
  if (hiddenByUser) return false;
  if (fullscreen?.active) return setting('peek', true) && Boolean(!watching || scheduler.pending || peekOpen || Date.now() < peekUntil);
  if (autoHide() && !scheduler.pending && !panelOpen) return false;
  return true;
}

function glide(target) {
  clearInterval(tween);
  const from = win.getBounds();
  const start = Date.now();
  tween = setInterval(() => {
    const k = Math.min(1, (Date.now() - start) / 220);
    const e = 1 - (1 - k) ** 3;
    win.setBounds({ x: Math.round(from.x + (target.x - from.x) * e), y: Math.round(from.y + (target.y - from.y) * e), width: target.width, height: target.height });
    if (k === 1) clearInterval(tween);
  }, 16);
}

function relocate() {
  moveTo(spotFor(lastWindow));
}

/**
 * Given: the auto-hide setting and what Bit is doing.
 * Approach: with auto-hide on, Bit stays hidden until something is due. It
 * pops up (without taking focus) for an alert, then slips away a few seconds
 * after the alert is handled and the panel is closed.
 */
function syncVisibility() {
  clearTimeout(hideTimer);
  if (!win) return;
  if (summoned) {
    if (!win.isVisible() || leaving) appear();
    return;
  }
  // A full-screen app. With peeking off Bit waits it out. With it on, he
  // keeps peeking over the bottom edge, except during a video, when he only
  // comes up for a waiting reminder or break (or a short focus nudge).
  // The Mac notification goes through either way.
  if (fullscreen?.active) {
    clearTimeout(peekTimer);
    const wanted = setting('peek', true) && (!watching || scheduler.pending || peekOpen || Date.now() < peekUntil);
    if (wanted) {
      if (!win.isVisible() || leaving) appear();
      if (watching && !scheduler.pending && !peekOpen) peekTimer = setTimeout(syncVisibility, Math.max(0, peekUntil - Date.now()) + 50);
    } else {
      vanish();
    }
    return;
  }
  if (!autoHide()) {
    if ((!win.isVisible() || leaving) && !hiddenByUser) appear();
    return;
  }
  if (scheduler.pending) {
    if (!win.isVisible() || leaving) appear();
    return;
  }
  if (panelOpen || dragTimer) return;
  hideTimer = setTimeout(() => {
    if (autoHide() && !scheduler.pending && !panelOpen && win.isVisible()) vanish();
  }, 3000);
}

/**
 * Given: whether the panel is opening.
 * Approach: the window grows from Bit's corner toward whichever side has room
 * on this screen, so the panel is never cut off, and tells the page which
 * side that is so Bit stays put and the popover's tail points at him.
 */
function setPanel(open) {
  panelOpen = open;
  const b = win.getBounds();
  if (!open) {
    const left = store.get('panelSide') === 'left';
    win.setBounds({ x: left ? b.x : b.x + b.width - PET.width, y: b.y + b.height - PET.height, ...PET });
    if (summoned) {
      // The visit is over: back to peeking (or hiding) in full screen, or to
      // the usual rules on the desktop.
      summoned = false;
      relocate();
    }
    syncVisibility();
    return;
  }
  const { workArea } = screen.getDisplayMatching(b);
  const left = b.x + b.width - PANEL.width < workArea.x;
  store.set('panelSide', left ? 'left' : 'right');
  const height = Math.min(PANEL.height, b.y + b.height - workArea.y);
  const x = left ? b.x : b.x + b.width - PANEL.width;
  send('panel-side', left ? 'left' : 'right');
  win.setBounds({ x, y: b.y + b.height - height, width: PANEL.width, height });
  win.focus();
}

/**
 * Given: the summon shortcut, a click on a peeking Bit, or the menu item.
 * Approach: mark Bit as summoned so nothing hides him, move him to a full
 * spot (out of the peek, if a full-screen app is in front), then open the
 * panel on the Ask tab once he has climbed up.
 */
function summon() {
  if (!win) return;
  if (panelOpen) { app.focus({ steal: true }); win.focus(); send('open-panel', 'ask'); return; }
  summoned = true;
  peekOpen = false;
  const spot = spotFor(lastWindow);
  const needsMove = spot && (spot.mode !== mode || win.getBounds().height !== spot.bounds.height);
  if (needsMove) moveTo(spot);
  syncVisibility();
  setTimeout(() => {
    if (!win || !summoned) return;
    app.focus({ steal: true });
    appear({ focus: true });
    send('open-panel', 'ask');
  }, needsMove ? QUIET_LEAVE_MS + 450 : 120);
}

/**
 * Given: the front app and window title while a focus session runs.
 * Approach: if it's a distraction, Bit gives a stern look and a short line,
 * at most once every two minutes (sooner if you switch to a different
 * distraction). In a full-screen video he peeks up to say it.
 */
function checkFocus(info) {
  const now = Date.now();
  if (!(scheduler.focusUntil > now) || !setting('focusBuddy', true)) { lastDistraction = null; return; }
  const what = distraction(info);
  if (!what) { lastDistraction = null; return; }
  if (what === lastDistraction && now - lastNudge < NUDGE_EVERY) return;
  lastDistraction = what;
  lastNudge = now;
  const mins = Math.ceil((scheduler.focusUntil - now) / 60000);
  if (fullscreen?.active) { peekUntil = now + 6000; syncVisibility(); }
  else if (!win.isVisible() && !hiddenByUser) appear();
  send('nudge', { text: nudgeText(what, mins, nudges++) });
}

/**
 * Given: the front window, while it is in full screen.
 * Approach: decide whether a video is playing (see video.js). The app and
 * title answer most cases at once; otherwise ask macOS which apps keep the
 * display awake, at most every two seconds. Bit hides or comes back when the
 * answer changes, so pausing a video brings him back to peek.
 */
async function checkVideo(info) {
  if (!info.full) {
    if (watching) { watching = false; syncVisibility(); }
    return;
  }
  let now = isWatching(info);
  if (!now) {
    if (Date.now() - videoCheck < 2000) return;
    videoCheck = Date.now();
    now = isWatching(info, await readAssertions());
  }
  if (now !== watching) {
    watching = now;
    console.log(`[bit] ${info.app}: ${now ? 'video playing, Bit stays away' : 'no video, Bit peeks'}`);
    if (fullscreen?.active) syncVisibility();
  }
}

/**
 * Given: the time of day and when the last briefing was.
 * Approach: the first time Bit is around between 5 AM and 5 PM each day
 * (start, wake or unlock), refresh the calendars, then queue a short summary
 * of the day built from real data. Waits for a focus session like any alert.
 */
async function maybeBrief() {
  const now = new Date();
  if (!setting('briefing', true) || store.get('lastBriefing') === dayKey() || now.getHours() < 5 || now.getHours() >= 17) return;
  store.set('lastBriefing', dayKey());
  await connections.syncFeeds();
  const b = briefing(fullState());
  if (b) scheduler.enqueue({ kind: 'briefing', label: b.label, text: b.text, key: `briefing:${dayKey()}` });
}

function notify({ text, label }) {
  if (Notification.isSupported()) new Notification({ title: label || 'Bit', body: text, silent: false }).show();
}

/** Everything the panel shows: reminders, settings, connections and where Bit is. */
function fullState() {
  return { ...scheduler.snapshot(), ...connections.snapshot(), ai: assistant.status, music: music.state, mode };
}

/**
 * Given: a GitHub token.
 * Approach: keep it encrypted with the macOS keychain-backed safeStorage key,
 * so bit.json never holds it in plain text.
 */
const tokenCrypto = {
  encrypt: (text) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text).toString('base64') : `plain:${text}`),
  decrypt: (saved) => (saved.startsWith('plain:') ? saved.slice(6) : safeStorage.decryptString(Buffer.from(saved, 'base64'))),
};

function trayIcon() {
  const icon = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  return icon;
}

function formatWhen(ms) {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

function updateTray() {
  if (!tray) return;
  const { reminders, focusUntil } = scheduler.snapshot();
  const next = reminders[0];
  const soon = connections.snapshot().upcoming.find((i) => i.start > Date.now() && !i.allDay);
  const focusing = focusUntil > Date.now();
  const visible = Boolean(win && win.isVisible() && !leaving);
  tray.setToolTip(next ? `Next: ${next.text}` : 'Bit');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: next ? `Next: ${next.text.slice(0, 40)} (${formatWhen(next.snooze || next.at)})` : 'No reminders yet', enabled: false },
    ...(soon ? [{ label: `${soon.kind === 'due' ? 'Due' : 'Up next'}: ${soon.title.slice(0, 40)} (${formatWhen(soon.start)})`, enabled: false }] : []),
    ...(music.state.playing ? [{ label: `♪ ${music.state.track} · ${music.state.artist}`.slice(0, 60), enabled: false }] : []),
    { type: 'separator' },
    { label: 'Ask Bit…', accelerator: SUMMON_KEY, click: () => summon() },
    { label: 'Add reminder…', click: () => { hiddenByUser = false; appear({ focus: true }); send('open-panel', 'remind'); } },
    { label: focusing ? 'Stop focus' : 'Start 25-min focus', click: () => scheduler.toggleFocus() },
    { type: 'separator' },
    { label: visible ? 'Hide Bit' : 'Show Bit', click: () => { hiddenByUser = visible; if (visible) vanish(); else appear(); updateTray(); } },
    ...(fullscreen?.blocked ? [{ label: 'Allow hiding during full-screen apps…', click: () => shell.openExternal(SETTINGS_URL) }] : []),
    { label: 'Hide until something is due', type: 'checkbox', checked: autoHide(), click: (item) => scheduler.setSetting('autoHide', item.checked) },
    { label: 'Open at login', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { type: 'separator' },
    { label: 'Quit Bit', click: () => app.quit() },
  ]));
}

function registerIpc() {
  ipcMain.handle('state:get', () => fullState());
  ipcMain.on('reminder:add', (_e, reminder) => {
    const text = String(reminder?.text || '').trim().slice(0, 120);
    const at = Number(reminder?.at);
    const repeat = ['once', 'daily', 'weekdays'].includes(reminder?.repeat) ? reminder.repeat : 'once';
    if (text && Number.isFinite(at)) scheduler.addReminder({ text, at, repeat });
  });
  ipcMain.on('reminder:remove', (_e, id) => scheduler.removeReminder(String(id)));
  ipcMain.on('alert:done', () => scheduler.done());
  ipcMain.on('alert:snooze', () => scheduler.snooze());
  ipcMain.on('focus:toggle', (_e, minutes) => scheduler.toggleFocus(Number(minutes) || 25));
  ipcMain.on('settings:set', (_e, { key, value }) => {
    if (['water', 'stretch', 'headphones', 'autoHide', 'perch', 'peek', 'classes', 'canvas', 'briefing', 'focusBuddy', 'music'].includes(key)) {
      scheduler.setSetting(key, Boolean(value));
      if (key === 'perch' || key === 'peek') { syncVisibility(); relocate(); }
    }
  });
  ipcMain.on('feed:add', (_e, { url, name } = {}) => connections.addFeed(String(url || ''), String(name || '')));
  ipcMain.on('feed:remove', (_e, id) => connections.removeFeed(String(id)));
  ipcMain.on('feed:sync', () => connections.syncFeeds());
  ipcMain.on('github:token', (_e, token) => connections.setGithubToken(String(token || '')));
  ipcMain.handle('ai:ask', (_e, text) => {
    const question = String(text || '').trim().slice(0, 500);
    if (!question) return null;
    const known = quickAnswer(question, fullState());
    if (known) return { id: `q${Date.now()}`, text: known };
    return { id: assistant.ask(question, describeSchedule(fullState())) };
  });
  ipcMain.on('ai:reset', () => assistant.reset());
  ipcMain.on('summon', () => summon());
  ipcMain.on('link:open', (_e, url) => {
    if (/^https:\/\//.test(String(url))) shell.openExternal(String(url));
  });
  ipcMain.on('panel', (_e, open) => { if (mode !== 'peek') setPanel(Boolean(open)); });
  // Clicking a peeking Bit with a reminder waiting opens the whole message above his head.
  ipcMain.on('peek:open', (_e, open) => {
    if (mode !== 'peek' || Boolean(open) === peekOpen) return;
    peekOpen = Boolean(open);
    const b = win.getBounds();
    const size = peekOpen ? PEEK_OPEN : PEEK;
    win.setBounds({ x: b.x + b.width - size.width, y: b.y + b.height - size.height, ...size });
    if (peekOpen) win.focus();
    else syncVisibility();
  });
  ipcMain.on('mouse:ignore', (_e, ignore) => win?.setIgnoreMouseEvents(Boolean(ignore), { forward: true }));

  // Dragging Bit moves the whole window: follow the cursor until the mouse is released.
  ipcMain.on('drag:start', () => {
    const c = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const offset = { x: c.x - b.x, y: c.y - b.y };
    clearInterval(dragTimer);
    dragTimer = setInterval(() => {
      const p = screen.getCursorScreenPoint();
      win.setPosition(p.x - offset.x, p.y - offset.y);
    }, 16);
  });
  ipcMain.on('drag:end', () => {
    clearInterval(dragTimer);
    dragTimer = null;
    // Where you drop Bit becomes his corner; he stays there for a minute
    // before going back to sitting on windows.
    if (mode !== 'peek') {
      saveAnchor();
      setMode('home');
      perchPausedUntil = Date.now() + 60 * 1000;
    }
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  store = new Store(path.join(app.getPath('userData'), 'bit.json'), {
    reminders: [],
    settings: { water: false, stretch: false, headphones: true, autoHide: false, perch: true, peek: true },
  });
  scheduler = new Scheduler(store);
  connections = new Connections(store, tokenCrypto, (url, opts) => require('electron').net.fetch(url, opts));
  scheduler.on('alert', (alert) => notify(alert));
  scheduler.on('alert', (alert) => send('alert', alert));
  scheduler.on('change', () => { send('state', fullState()); updateTray(); syncVisibility(); });
  connections.on('alert', (alert) => scheduler.enqueue(alert));
  connections.on('change', () => { send('state', fullState()); updateTray(); });

  registerIpc();
  createWindow();
  tray = new Tray(trayIcon());
  updateTray();
  setInterval(updateTray, 60 * 1000);
  trackCursor();
  scheduler.start();
  connections.start();

  assistant = new Assistant(helperCandidates(path.join(__dirname, '..', '..'), app.isPackaged ? process.resourcesPath : null));
  assistant.on('status', () => send('state', fullState()));
  assistant.on('reply', (reply) => send('ai', reply));
  assistant.on('error', ({ id, message }) => send('ai', { id, error: message, done: true }));
  assistant.on('action', (action) => {
    // The model only proposes actions; check them before doing anything.
    if (action.action === 'addReminder' && action.text && Number.isFinite(action.at) && action.at > Date.now()) {
      scheduler.addReminder({ text: String(action.text).slice(0, 120), at: action.at, repeat: 'once' });
      send('ai', { id: action.id, did: `Reminder added for ${formatWhen(action.at)}` });
    }
    if (action.action === 'startFocus' && !(scheduler.focusUntil > Date.now())) {
      scheduler.toggleFocus(Number(action.minutes) || 25);
      send('ai', { id: action.id, did: `Focus started` });
    }
  });
  assistant.start();
  fullscreen = new FullscreenWatcher();
  fullscreen.on('change', (active) => {
    peekUntil = 0;
    if (!active) watching = false;
    peekOpen = false;
    // A visit belongs to the screen it started on.
    if (summoned && !panelOpen) summoned = false;
    // Move first (quietly, out of sight), then decide whether to show him,
    // so he never flashes at his old spot before going to the new one.
    relocate();
    syncVisibility();
    updateTray();
  });
  fullscreen.on('window', (info) => { lastWindow = info; relocate(); checkFocus(info); checkVideo(info); });
  fullscreen.on('blocked', () => {
    updateTray();
    notify({ text: 'To hide during full-screen videos, give Accessibility access in System Settings. The menu bar icon has a shortcut.' });
  });
  fullscreen.start();
  // Music: Bit grooves while Spotify or Apple Music plays (if the setting is on).
  music.on('change', () => { send('state', fullState()); updateTray(); });
  const syncMusic = () => (setting('music', true) ? music.start() : music.stop());
  scheduler.on('change', syncMusic);
  syncMusic();

  // Give the calendars a moment to load before the day's briefing.
  setTimeout(maybeBrief, 15000);
  for (const event of ['resume', 'unlock-screen']) powerMonitor.on(event, () => setTimeout(maybeBrief, 15000));
  if (!globalShortcut.register(SUMMON_KEY, summon)) console.log(`[bit] could not register ${SUMMON_KEY}; another app is using it`);
});

app.on('second-instance', () => { hiddenByUser = false; if (win) appear(); syncVisibility(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { music.stop(); scheduler?.stop(); connections?.stop(); assistant?.stop(); fullscreen?.stop(); store?.flush(); });
app.on('window-all-closed', () => app.quit());
