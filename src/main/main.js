const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, screen, nativeImage, shell } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { Scheduler } = require('./scheduler');
const { FullscreenWatcher, SETTINGS_URL } = require('./fullscreen');

const PET = { width: 200, height: 250 };
const PANEL = { width: 300, height: 610 };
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
const LEAVE_MS = 520;

/**
 * Given: a request to show or hide Bit.
 * Approach: the window itself appears or disappears instantly, so the page
 * plays the motion. Showing: show the window, then let Bit pop up out of the
 * ground. Hiding: let Bit duck and sink first, then hide the window. A show
 * that arrives mid-exit cancels the exit.
 */
function appear({ focus = false } = {}) {
  clearTimeout(leaveTimer);
  const wasHidden = !win.isVisible() || leaving;
  leaving = false;
  if (!win.isVisible()) (focus ? win.show() : win.showInactive());
  else if (focus) win.focus();
  if (wasHidden) send('presence', { visible: true });
}

function vanish() {
  if (!win.isVisible() || leaving) return;
  leaving = true;
  send('presence', { visible: false });
  leaveTimer = setTimeout(() => {
    leaving = false;
    win.hide();
    updateTray();
  }, LEAVE_MS);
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
  const bottom = saved ? saved.bottom : workArea.y + workArea.height - 8;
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
  // Stay out of full-screen apps such as videos and presentations.
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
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
    const left = panelOpen && store.get('panelSide') === 'left';
    const centerX = left ? b.x + PET.width / 2 : b.x + b.width - PET.width / 2;
    send('cursor', { dx: c.x - centerX, dy: c.y - (b.y + b.height - 130) });
  }, 50);
}

const autoHide = () => Boolean(store.get('settings').autoHide);

/**
 * Given: the auto-hide setting and what Bit is doing.
 * Approach: with auto-hide on, Bit stays hidden until something is due. It
 * pops up (without taking focus) for an alert, then slips away a few seconds
 * after the alert is handled and the panel is closed.
 */
function syncVisibility() {
  clearTimeout(hideTimer);
  if (!win) return;
  // A full-screen app (video, slides, game) always wins: Bit waits it out
  // and the Mac notification still goes through.
  if (fullscreen?.active) {
    vanish();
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
  ipcMain.handle('state:get', () => scheduler.snapshot());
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
    if (['water', 'stretch', 'headphones', 'autoHide'].includes(key)) scheduler.setSetting(key, Boolean(value));
  });
  ipcMain.on('panel', (_e, open) => setPanel(Boolean(open)));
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
    saveAnchor();
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  store = new Store(path.join(app.getPath('userData'), 'bit.json'), {
    reminders: [],
    settings: { water: false, stretch: false, headphones: true, autoHide: false },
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
  fullscreen.on('change', () => { syncVisibility(); updateTray(); });
  fullscreen.on('blocked', () => {
    updateTray();
    notify('To hide during full-screen videos, give Accessibility access in System Settings. The menu bar icon has a shortcut.');
  });
  fullscreen.start();
});

app.on('second-instance', () => { hiddenByUser = false; if (win) appear(); syncVisibility(); });
app.on('before-quit', () => { scheduler?.stop(); fullscreen?.stop(); store?.flush(); });
app.on('window-all-closed', () => app.quit());
