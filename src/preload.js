// Exposes a small, safe API to the widget page. The page has no Node access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  hide: () => ipcRenderer.send('win:hide'),
  setPinned: (on) => ipcRenderer.send('win:pin', on),
  getPinned: () => ipcRenderer.invoke('win:getPin'),
  activeReminders: () => ipcRenderer.invoke('reminders:active'),
  onReminders: (cb) => ipcRenderer.on('reminders', (_e, list) => cb(list)),
  snooze: (key, minutes) => ipcRenderer.send('reminder:snooze', key, minutes),
  dismiss: (key) => ipcRenderer.send('reminder:dismiss', key),
});
