# Desk Widget

A small Tasks, Calendar and Notes widget for the Windows 11 desktop. It sits in a
corner of your screen and lives in the system tray (the icons by the clock on the taskbar).

## Run it (first time)

1. Install **Node.js LTS** from https://nodejs.org (accept the defaults).
2. Open this folder in File Explorer, click the address bar, type `cmd`, press Enter.
3. Run:
   ```
   npm install
   npm start
   ```
   The widget appears in the top-right corner, and a blue check-mark icon appears in the tray.

To make a normal Windows installer (`.exe`) instead, run `npm run dist`. The installer
is written to the `dist` folder.

## Using it

| What | How |
| --- | --- |
| Show / hide | Click the tray icon, or press **Ctrl+Alt+W** |
| Move | Drag the clock area at the top |
| Resize | Drag any edge |
| Keep above other windows | 📌 button, or tray menu |
| Start with Windows | Tray menu (right-click the tray icon) |
| Opacity | Tray menu |
| Quit | Tray menu, **Quit Desk Widget** (the ✕ button only hides it) |

- **Tasks:** add with an optional due date; filter by To do / Today / Done / All;
  double-click a task to rename it. Overdue dates show in red.
- **Calendar:** pick a day, add events with an optional time. Blue dots mark events,
  yellow dots mark tasks due that day. Click the month name to jump back to today.
- **Reminders:** when adding a task (with a due date) or an event, pick a reminder:
  at the time, 5/10/15/30 min, 1-2 hours or 1 day before. Items without a time count as
  09:00. Click the 🔔 on any item to change its reminder. When a reminder is due you get a
  Windows notification **and** a card at the top of the widget with **Snooze 10 min** and
  **✕** (dismiss). Reminders missed while the PC was off show up when it starts, if they
  are less than 12 hours old. The widget must be running (it sits in the tray) to remind you.
- **Clock:** live 24-hour HH:MM:SS.
- **Notes:** saves automatically as you type. Search filters by title and text.
  Delete asks you to click twice.

## Where your data lives

Everything is stored on your computer only, in
`%APPDATA%\Desk Widget\data.json` (tray menu, **Open data folder**). Nothing is sent online.
Copy that file to back up.

## Known limits (v0.2)

- **Win+D (Show desktop) hides the widget** like any other window. Click the tray icon
  or press Ctrl+Alt+W to bring it back. Windows has no supported way for apps to pin
  themselves to the desktop wallpaper layer.
- The calendar is local only; it does not sync with Outlook or Google Calendar yet.
- Windows notifications are most reliable from the installed version (`npm run dist`).
  If they don't appear when running with `npm start`, the in-widget reminder card still does.
  Focus / Do not disturb also hides Windows notifications.

## Tech

Electron (Chromium + Node.js). Main process: `src/main.js` (window, tray, hotkey, file
storage). Page: `src/renderer/`. The page runs sandboxed with no Node access; it talks
to the main process only through `src/preload.js`.
