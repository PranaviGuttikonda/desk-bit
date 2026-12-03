const { contextBridge, ipcRenderer } = require('electron');

// The only bridge between the page and the main process.
contextBridge.exposeInMainWorld('bit', {
  getState: () => ipcRenderer.invoke('state:get'),
  addReminder: (reminder) => ipcRenderer.send('reminder:add', reminder),
  removeReminder: (id) => ipcRenderer.send('reminder:remove', id),
  done: () => ipcRenderer.send('alert:done'),
  snooze: () => ipcRenderer.send('alert:snooze'),
  toggleFocus: (minutes) => ipcRenderer.send('focus:toggle', minutes),
  setSetting: (key, value) => ipcRenderer.send('settings:set', { key, value }),
  setPanel: (open) => ipcRenderer.send('panel', open),
  openPeek: (open) => ipcRenderer.send('peek:open', open),
  ignoreMouse: (ignore) => ipcRenderer.send('mouse:ignore', ignore),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragEnd: () => ipcRenderer.send('drag:end'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onAlert: (fn) => ipcRenderer.on('alert', (_e, a) => fn(a)),
  onCursor: (fn) => ipcRenderer.on('cursor', (_e, c) => fn(c)),
  onOpenPanel: (fn) => ipcRenderer.on('open-panel', () => fn()),
  onPanelSide: (fn) => ipcRenderer.on('panel-side', (_e, side) => fn(side)),
  onMode: (fn) => ipcRenderer.on('mode', (_e, mode) => fn(mode)),
  onPresence: (fn) => ipcRenderer.on('presence', (_e, p) => fn(p)),
});
