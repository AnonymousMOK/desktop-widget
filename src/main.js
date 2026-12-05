// Desk Widget: main process.
// Creates a frameless widget window on the desktop, a system tray icon,
// a global show/hide shortcut, and stores all data as JSON in the user's
// AppData folder (%APPDATA%\Desk Widget\data.json).

const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, screen, globalShortcut, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const HOTKEY = 'CommandOrControl+Alt+W';
const DATA_FILE = () => path.join(app.getPath('userData'), 'data.json');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const REMINDERS_FILE = () => path.join(app.getPath('userData'), 'reminders.json');

const DEFAULT_DATA = { tasks: [], events: [], notes: [] };
const DEFAULT_SETTINGS = { bounds: null, alwaysOnTop: false, openAtLogin: false, opacity: 0.92 };

let win = null;
let tray = null;
let settings = { ...DEFAULT_SETTINGS };
let quitting = false;
let data = { tasks: [], events: [], notes: [] };       // latest saved data, used for reminders
let reminderState = { fired: {}, snoozed: {} };      // keyed by reminder key
const activeAlerts = new Map();                      // key -> reminder shown in the widget

// ---------- storage ----------

function readJson(file, fallback) {
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Keep a copy of an unreadable file instead of silently overwriting it.
      try { fs.copyFileSync(file, file + '.corrupt-' + Date.now()); } catch (_) {}
    }
    return { ...fallback };
  }
}

// Write to a temp file, then rename, so a crash mid-write never loses data.
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function saveSettings() {
  writeJson(SETTINGS_FILE(), settings);
}

// ---------- window ----------

function defaultBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 360, height = 560;
  return { width, height, x: workArea.x + workArea.width - width - 24, y: workArea.y + 24 };
}

// Make sure saved bounds are still on a connected screen (monitors change).
function visibleBounds(b) {
  if (!b) return defaultBounds();
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 &&
    b.y >= a.y - 10 && b.y < a.y + a.height - 40);
  return onScreen ? b : defaultBounds();
}

function createWindow() {
  win = new BrowserWindow({
    ...visibleBounds(settings.bounds),
    minWidth: 300,
    minHeight: 400,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true, // lives in the system tray, not as a taskbar button
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setOpacity(settings.opacity);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());

  // Remember position and size.
  let t = null;
  const remember = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (win && !win.isDestroyed()) { settings.bounds = win.getBounds(); saveSettings(); }
    }, 400);
  };
  win.on('move', remember);
  win.on('resize', remember);

  // Closing hides to tray; quit from the tray menu.
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });

  // Open links in the normal browser, never inside the widget.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible() && win.isFocused()) win.hide();
  else { win.show(); win.focus(); }
}

// ---------- tray ----------

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Show / hide widget', accelerator: HOTKEY, click: toggleWindow },
    { type: 'separator' },
    {
      label: 'Keep on top of other windows', type: 'checkbox', checked: settings.alwaysOnTop,
      click: (item) => { settings.alwaysOnTop = item.checked; win.setAlwaysOnTop(item.checked); saveSettings(); },
    },
    {
      label: 'Start with Windows', type: 'checkbox', checked: settings.openAtLogin,
      click: (item) => {
        settings.openAtLogin = item.checked;
        app.setLoginItemSettings({ openAtLogin: item.checked });
        saveSettings();
      },
    },
    {
      label: 'Opacity',
      submenu: [1, 0.92, 0.8, 0.7].map((v) => ({
        label: Math.round(v * 100) + '%', type: 'radio', checked: settings.opacity === v,
        click: () => { settings.opacity = v; win.setOpacity(v); saveSettings(); },
      })),
    },
    {
      label: 'Reset position',
      click: () => { win.setBounds(defaultBounds()); win.show(); },
    },
    { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: 'Quit Desk Widget', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip('Desk Widget (Ctrl+Alt+W)');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', toggleWindow);
}

// ---------- IPC ----------

function registerIpc() {
  ipcMain.handle('data:load', () => data);
  ipcMain.handle('data:save', (_e, data) => {
    // Only accept the expected shape from the page.
    if (!data || !Array.isArray(data.tasks) || !Array.isArray(data.events) || !Array.isArray(data.notes)) {
      throw new Error('Invalid data');
    }
    const clean = { tasks: data.tasks, events: data.events, notes: data.notes };
    writeJson(DATA_FILE(), clean);
    setData(clean);
    return true;
  });
  ipcMain.on('win:hide', () => win && win.hide());
  ipcMain.on('win:pin', (_e, on) => {
    settings.alwaysOnTop = !!on;
    win.setAlwaysOnTop(settings.alwaysOnTop);
    saveSettings();
    tray.setContextMenu(buildTrayMenu());
  });
  ipcMain.handle('win:getPin', () => settings.alwaysOnTop);
  ipcMain.handle('reminders:active', () => [...activeAlerts.values()]);
  ipcMain.on('reminder:snooze', (_e, key, minutes) => snoozeReminder(String(key), Number(minutes) || 10));
  ipcMain.on('reminder:dismiss', (_e, key) => dismissReminder(String(key)));
}

// ---------- reminders ----------
// Each task/event may have `remind`: minutes before its time (0 = at the time),
// or null for no reminder. Items without a time use 9:00 on their date.

const MISSED_WINDOW_MS = 12 * 60 * 60 * 1000; // still show reminders missed while the PC was off, up to 12 h
const DEFAULT_TIME = '09:00';

function setData(d) { data = d; checkReminders(); }

function itemTime(dateStr, timeStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const [hh, mm] = String(timeStr || DEFAULT_TIME).split(':').map(Number);
  if (![y, m, d, hh, mm].every(Number.isFinite)) return null;
  return new Date(y, m - 1, d, hh, mm).getTime();
}

function listReminders() {
  const out = [];
  const add = (type, item, date, time) => {
    if (!date || item.remind === null || item.remind === undefined) return;
    const remind = Number(item.remind);
    const at = itemTime(date, time);
    if (!Number.isFinite(remind) || at === null) return;
    const remindAt = at - remind * 60000;
    out.push({ key: `${type}:${item.id}:${remindAt}`, type, id: item.id, text: String(item.text || ''),
      date, time: time || null, at, remindAt });
  };
  for (const e of data.events || []) add('event', e, e.date, e.time);
  for (const t of data.tasks || []) if (!t.done) add('task', t, t.due, t.time);
  return out;
}

function saveReminderState() {
  // Forget keys older than 3 days so the file stays small.
  const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
  for (const bucket of ['fired', 'snoozed']) {
    for (const [k, v] of Object.entries(reminderState[bucket])) if (v < cutoff) delete reminderState[bucket][k];
  }
  writeJson(REMINDERS_FILE(), reminderState);
}

function describe(r) {
  const mins = Math.round((r.at - Date.now()) / 60000);
  const when = r.time ? r.time : 'today';
  if (mins > 1) return `${r.type === 'task' ? 'Task due' : 'Starts'} at ${when} (in ${mins >= 120 ? Math.round(mins / 60) + ' h' : mins + ' min'})`;
  if (mins >= -1) return r.type === 'task' ? 'Task due now' : 'Starting now';
  return r.type === 'task' ? `Task was due at ${when}` : `Started at ${when}`;
}

function fireReminder(r) {
  reminderState.fired[r.key] = Date.now();
  delete reminderState.snoozed[r.key];
  saveReminderState();

  const alert = { ...r, detail: describe(r) };
  activeAlerts.set(r.key, alert);

  if (Notification.isSupported()) {
    const n = new Notification({
      title: (r.type === 'task' ? '✅ ' : '📅 ') + r.text,
      body: alert.detail,
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    });
    n.on('click', () => { win.show(); win.focus(); });
    n.show();
  }
  // Also show it inside the widget, in case Windows notifications are off (Focus mode etc.).
  if (win && !win.isDestroyed()) {
    win.webContents.send('reminders', [...activeAlerts.values()]);
    if (!win.isVisible()) win.showInactive();
    win.flashFrame(true);
  }
}

function checkReminders() {
  const now = Date.now();
  const valid = new Set();
  for (const r of listReminders()) {
    valid.add(r.key);
    if (reminderState.fired[r.key]) continue;
    const dueAt = Math.max(r.remindAt, reminderState.snoozed[r.key] || 0);
    if (now >= dueAt && now - dueAt < MISSED_WINDOW_MS) fireReminder(r);
  }
  // Drop alerts whose item was deleted, completed or rescheduled.
  let changed = false;
  for (const k of activeAlerts.keys()) if (!valid.has(k)) { activeAlerts.delete(k); changed = true; }
  if (changed && win && !win.isDestroyed()) win.webContents.send('reminders', [...activeAlerts.values()]);
}

function snoozeReminder(key, minutes) {
  activeAlerts.delete(key);
  delete reminderState.fired[key];
  reminderState.snoozed[key] = Date.now() + minutes * 60000;
  saveReminderState();
  if (win) win.webContents.send('reminders', [...activeAlerts.values()]);
}

function dismissReminder(key) {
  activeAlerts.delete(key);
  if (win) win.webContents.send('reminders', [...activeAlerts.values()]);
}

// ---------- app lifecycle ----------

// Only one copy of the widget at a time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

  app.whenReady().then(() => {
    app.setAppUserModelId('local.deskwidget.app');
    settings = readJson(SETTINGS_FILE(), DEFAULT_SETTINGS);
    data = readJson(DATA_FILE(), DEFAULT_DATA);
    reminderState = readJson(REMINDERS_FILE(), { fired: {}, snoozed: {} });
    registerIpc();
    createWindow();
    createTray();
    globalShortcut.register(HOTKEY, toggleWindow);
    // Check every 15 seconds, starting once the page has loaded.
    win.webContents.once('did-finish-load', () => {
      checkReminders();
      setInterval(checkReminders, 15 * 1000);
    });
  });

  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // Keep running in the tray when the window is closed.
  app.on('window-all-closed', () => {});
}
