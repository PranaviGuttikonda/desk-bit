const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { Scheduler } = require('./scheduler');

const PET = { width: 320, height: 400 };
const PANEL_HEIGHT = 760;
const ASSETS = path.join(__dirname, '../../assets');

let win = null;
let tray = null;
let store = null;
let scheduler = null;
let dragTimer = null;

if (!app.requestSingleInstanceLock()) app.quit();

/**
 * Given: the saved bottom-left corner of the pet window, if any.
 * Approach: start in the bottom-right corner of the main screen the first time,
 * then remember where the person dragged Bit to.
 */
function startBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const saved = store.get('anchor');
  const x = saved ? saved.x : workArea.x + workArea.width - PET.width - 24;
  const bottom = saved ? saved.bottom : workArea.y + workArea.height - 8;
  return { x, y: bottom - PET.height, ...PET };
}

function saveAnchor() {
  const b = win.getBounds();
  store.set('anchor', { x: b.x, bottom: b.y + b.height });
}

function createWindow() {
  win = new BrowserWindow({
    ...startBounds(),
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
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks pass through the empty parts of the window; the renderer turns
  // this off while the pointer is over Bit or one of its controls.
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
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
    send('cursor', { dx: c.x - (b.x + b.width / 2), dy: c.y - (b.y + b.height - 200) });
  }, 50);
}

function setPanel(open) {
  const b = win.getBounds();
  const height = open ? PANEL_HEIGHT : PET.height;
  win.setBounds({ x: b.x, y: b.y + b.height - height, width: PET.width, height });
  if (open) win.focus();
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
  const visible = win && win.isVisible();
  tray.setToolTip(next ? `Next: ${next.text}` : 'Bit');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: next ? `Next: ${next.text.slice(0, 40)} (${formatWhen(next.snooze || next.at)})` : 'No reminders yet', enabled: false },
    { type: 'separator' },
    { label: 'Add reminder…', click: () => { win.show(); send('open-panel'); } },
    { label: focusing ? 'Stop focus' : 'Start 25-min focus', click: () => scheduler.toggleFocus() },
    { type: 'separator' },
    { label: visible ? 'Hide Bit' : 'Show Bit', click: () => { if (win.isVisible()) win.hide(); else win.show(); updateTray(); } },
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
  ipcMain.on('focus:toggle', () => scheduler.toggleFocus());
  ipcMain.on('settings:set', (_e, { key, value }) => {
    if (['water', 'stretch', 'headphones'].includes(key)) scheduler.setSetting(key, Boolean(value));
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
    settings: { water: false, stretch: false, headphones: true },
  });
  scheduler = new Scheduler(store);
  scheduler.on('alert', ({ text }) => notify(text));
  scheduler.on('alert', (alert) => send('alert', alert));
  scheduler.on('change', () => { send('state', scheduler.snapshot()); updateTray(); });

  registerIpc();
  createWindow();
  tray = new Tray(trayIcon());
  updateTray();
  setInterval(updateTray, 60 * 1000);
  trackCursor();
  scheduler.start();
});

app.on('second-instance', () => win?.show());
app.on('before-quit', () => { scheduler?.stop(); store?.flush(); });
app.on('window-all-closed', () => app.quit());
