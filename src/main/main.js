const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, screen, nativeImage, shell } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { Scheduler } = require('./scheduler');
const { FullscreenWatcher, SETTINGS_URL } = require('./fullscreen');

const PET = { width: 200, height: 250 };
const PEEK = { width: 170, height: 120 };
const PEEK_OPEN = { width: 260, height: 250 };
const PEEK_GRACE = 4000;
const PEEK_AFTER_MOVE = 3000;
const PANEL = { width: 300, height: 610 };
// Bit's feet are this far above the bottom of his window.
const FEET = 10;
const SELF = ['Electron', 'Bit'];
const ASSETS = path.join(__dirname, '../../assets');

let win = null;
let tray = null;
let store = null;
let scheduler = null;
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
// Full screen: Bit peeks for a few seconds after you enter and whenever you
// move the mouse, then hides; a waiting reminder keeps him up. `peekUntil`
// is when the current look ends.
let peekUntil = 0;
let peekOpen = false;
let peekTimer = null;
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
    // In a full-screen app, moving the mouse brings Bit up to peek (like the
    // video controls do); he slips away a few seconds after it stops.
    const moved = lastCursor && Math.hypot(c.x - lastCursor.x, c.y - lastCursor.y) > 8;
    lastCursor = c;
    if (moved && fullscreen?.active && setting('peek', true)) {
      const wasHidden = Date.now() >= peekUntil;
      peekUntil = Date.now() + PEEK_AFTER_MOVE;
      if (wasHidden) syncVisibility();
    }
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
    if (!setting('peek', true)) return home;
    const wb = info?.bounds;
    const display = wb ? screen.getDisplayMatching({ x: wb.x, y: wb.y, width: wb.w, height: wb.h }) : screen.getPrimaryDisplay();
    const { x, y, width, height } = display.bounds;
    return { mode: 'peek', bounds: { x: x + width - PEEK.width - 200, y: y + height - PEEK.height, ...PEEK } };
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
  if (hiddenByUser) return false;
  if (fullscreen?.active) return setting('peek', true) && Boolean(scheduler.pending || peekOpen || Date.now() < peekUntil);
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
  // A full-screen app (video, slides, game). With peeking off Bit waits it
  // out. With it on, he peeks while you move the mouse (and for a moment
  // after you enter), and stays up while a reminder or break is waiting.
  // The Mac notification goes through either way.
  if (fullscreen?.active) {
    clearTimeout(peekTimer);
    const wanted = setting('peek', true) && (scheduler.pending || peekOpen || Date.now() < peekUntil);
    if (wanted) {
      if (!win.isVisible() || leaving) appear();
      if (!scheduler.pending && !peekOpen) peekTimer = setTimeout(syncVisibility, Math.max(0, peekUntil - Date.now()) + 50);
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

function notify(text) {
  if (Notification.isSupported()) new Notification({ title: 'Bit', body: text, silent: false }).show();
}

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
  const focusing = focusUntil > Date.now();
  const visible = Boolean(win && win.isVisible() && !leaving);
  tray.setToolTip(next ? `Next: ${next.text}` : 'Bit');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: next ? `Next: ${next.text.slice(0, 40)} (${formatWhen(next.snooze || next.at)})` : 'No reminders yet', enabled: false },
    { type: 'separator' },
    { label: 'Add reminder…', click: () => { hiddenByUser = false; appear({ focus: true }); send('open-panel'); } },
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
  ipcMain.handle('state:get', () => ({ ...scheduler.snapshot(), mode }));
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
    if (['water', 'stretch', 'headphones', 'autoHide', 'perch', 'peek'].includes(key)) {
      scheduler.setSetting(key, Boolean(value));
      if (key === 'perch' || key === 'peek') { syncVisibility(); relocate(); }
    }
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
  scheduler.on('alert', ({ text }) => notify(text));
  scheduler.on('alert', (alert) => send('alert', alert));
  scheduler.on('change', () => { send('state', scheduler.snapshot()); updateTray(); syncVisibility(); });

  registerIpc();
  createWindow();
  tray = new Tray(trayIcon());
  updateTray();
  setInterval(updateTray, 60 * 1000);
  trackCursor();
  scheduler.start();
  fullscreen = new FullscreenWatcher();
  fullscreen.on('change', (active) => {
    peekUntil = active ? Date.now() + PEEK_GRACE : 0;
    peekOpen = false;
    // Move first (quietly, out of sight), then decide whether to show him,
    // so he never flashes at his old spot before going to the new one.
    relocate();
    syncVisibility();
    updateTray();
  });
  fullscreen.on('window', (info) => { lastWindow = info; relocate(); });
  fullscreen.on('blocked', () => {
    updateTray();
    notify('To hide during full-screen videos, give Accessibility access in System Settings. The menu bar icon has a shortcut.');
  });
  fullscreen.start();
});

app.on('second-instance', () => { hiddenByUser = false; if (win) appear(); syncVisibility(); });
app.on('before-quit', () => { scheduler?.stop(); fullscreen?.stop(); store?.flush(); });
app.on('window-all-closed', () => app.quit());
