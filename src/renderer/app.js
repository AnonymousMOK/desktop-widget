// Desk Widget: page logic for Tasks, Calendar and Notes.
// All user text is inserted with textContent, never as HTML.
'use strict';

const api = window.widget;
const $ = (id) => document.getElementById(id);

let state = { tasks: [], events: [], notes: [] };

// ---------- helpers ----------

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, '0');
// Local date as YYYY-MM-DD (not UTC, so "today" is right in every time zone).
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node[k] = v;
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function friendlyDate(s) {
  const t = todayStr();
  if (s === t) return 'Today';
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  if (s === ymd(tomorrow)) return 'Tomorrow';
  return parseYmd(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// 24-hour HH:MM, matching the clock.
function formatTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${pad(h)}:${pad(m)}`;
}

// ---------- reminder options ----------
// Value = minutes before the item's time; '' = no reminder.
// Items without a time are treated as 09:00 on their date.
const REMIND_OPTIONS = [
  ['', 'No reminder'], ['0', 'At time'], ['5', '5 min before'], ['10', '10 min before'],
  ['15', '15 min before'], ['30', '30 min before'], ['60', '1 hr before'],
  ['120', '2 hr before'], ['1440', '1 day before'],
];
const remindLabel = (v) => (REMIND_OPTIONS.find(([k]) => k === String(v ?? '')) || ['', 'Custom'])[1];
const toRemind = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

function fillRemindSelect(select, value) {
  select.replaceChildren(...REMIND_OPTIONS.map(([v, label]) => el('option', { value: v, text: label })));
  select.value = value === null || value === undefined ? '' : String(value);
}

// Small bell on each item; click it to change that item's reminder.
function bellButton(item, hasDate) {
  const on = item.remind !== null && item.remind !== undefined && hasDate;
  const btn = el('button', {
    class: 'bell' + (on ? ' on' : ''), text: '🔔',
    title: hasDate ? 'Reminder: ' + remindLabel(item.remind) + ' (click to change)' : 'Add a due date to set a reminder',
  });
  btn.addEventListener('click', () => {
    if (!hasDate) return;
    const sel = el('select');
    fillRemindSelect(sel, item.remind);
    let done = false;
    const finish = () => { if (done) return; done = true; item.remind = toRemind(sel.value); save(); renderAll(); };
    sel.addEventListener('change', finish);
    sel.addEventListener('blur', finish);
    btn.replaceWith(sel);
    sel.focus();
  });
  return btn;
}

// Debounced save so typing in notes does not write on every keystroke.
let saveTimer = null;
function save(immediate = false) {
  clearTimeout(saveTimer);
  const run = () => api.save(state).then(
    () => setNoteStatus('Saved'),
    (err) => { console.error(err); setNoteStatus('Could not save'); });
  if (immediate) run(); else saveTimer = setTimeout(run, 500);
}
window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); api.save(state); });

// ---------- clock ----------

// Live 24-hour HH:MM:SS clock, updated exactly on each second.
function tickClock() {
  const now = new Date();
  $('time').textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  $('date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

// ---------- tabs ----------

function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === name));
}

// ---------- tasks ----------

let taskFilter = 'active';

function renderTasks() {
  const t = todayStr();
  const list = $('taskList');
  list.replaceChildren();

  let items = state.tasks.filter((task) => {
    if (taskFilter === 'active') return !task.done;
    if (taskFilter === 'done') return task.done;
    if (taskFilter === 'today') return !task.done && task.due && task.due <= t;
    return true;
  });
  // Undone first, then by due date (no date last), then newest.
  items.sort((a, b) =>
    (a.done - b.done) ||
    ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0) ||
    (b.created - a.created));

  for (const task of items) {
    const meta = task.due
      ? el('span', { class: 'meta' + (!task.done && task.due < t ? ' overdue' : ''),
        text: friendlyDate(task.due) + (task.time ? ' ' + formatTime(task.time) : '') })
      : null;
    list.append(el('li', { class: task.done ? 'done' : '' },
      el('input', { type: 'checkbox', checked: task.done, title: 'Mark done',
        onchange: () => { task.done = !task.done; task.doneAt = task.done ? Date.now() : null; save(); renderAll(); } }),
      el('span', { class: 'text', text: task.text, title: 'Double-click to edit',
        ondblclick: (e) => editInline(e.target, task.text, (v) => { task.text = v; save(); renderAll(); }) }),
      meta,
      task.done ? null : bellButton(task, !!task.due),
      el('button', { class: 'icon-btn del', text: '🗑', title: 'Delete',
        onclick: () => { state.tasks = state.tasks.filter((x) => x !== task); save(); renderAll(); } }),
    ));
  }
  $('taskEmpty').style.display = items.length ? 'none' : 'block';
  const open = state.tasks.filter((x) => !x.done).length;
  $('taskCount').textContent = open ? String(open) : '';
}

// Replace a text span with an input; Enter saves, Escape cancels.
function editInline(span, value, onSave) {
  const input = el('input', { type: 'text', value, maxLength: 200 });
  input.style.flex = '1';
  let finished = false;
  const finish = (ok) => {
    if (finished) return; finished = true;
    const v = input.value.trim();
    if (ok && v) onSave(v); else renderAll();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  span.replaceWith(input);
  input.focus(); input.select();
}

// ---------- calendar ----------

let viewMonth = new Date(); viewMonth.setDate(1);
let selectedDay = todayStr();

function renderCalendar() {
  const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  $('monthLabel').textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  // Week starts on Sunday or Monday depending on the system locale where supported.
  let weekStart = 0;
  try { weekStart = (new Intl.Locale(navigator.language).weekInfo?.firstDay ?? 7) % 7; } catch (_) {}

  const wd = $('calWeekdays'); wd.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const d = new Date(2024, 0, 7 + ((weekStart + i) % 7)); // Jan 7 2024 was a Sunday
    wd.append(el('div', { text: d.toLocaleDateString(undefined, { weekday: 'narrow' }) }));
  }

  const offset = (first.getDay() - weekStart + 7) % 7;
  const start = new Date(first); start.setDate(1 - offset);
  const t = todayStr();
  const grid = $('calDays'); grid.replaceChildren();

  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const s = ymd(d);
    const hasEvent = state.events.some((e) => e.date === s);
    const hasTask = state.tasks.some((x) => !x.done && x.due === s);
    const classes = ['day'];
    if (d.getMonth() !== first.getMonth()) classes.push('other');
    if (s === t) classes.push('today');
    if (s === selectedDay) classes.push('selected');
    grid.append(el('button', { class: classes.join(' '), title: d.toDateString(),
      onclick: () => { selectedDay = s; if (d.getMonth() !== viewMonth.getMonth()) { viewMonth = new Date(d.getFullYear(), d.getMonth(), 1); } renderCalendar(); } },
      el('span', { text: String(d.getDate()) }),
      el('span', { class: 'dots' },
        hasEvent ? el('span', { class: 'dot' }) : null,
        hasTask ? el('span', { class: 'dot task' }) : null)));
  }
  renderDay();
}

function renderDay() {
  $('dayLabel').textContent = parseYmd(selectedDay).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const list = $('dayList'); list.replaceChildren();

  const events = state.events.filter((e) => e.date === selectedDay)
    .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  for (const ev of events) {
    list.append(el('li', {},
      el('span', { class: 'meta', text: ev.time ? formatTime(ev.time) : 'All day' }),
      el('span', { class: 'text', text: ev.text, title: 'Double-click to edit',
        ondblclick: (e) => editInline(e.target, ev.text, (v) => { ev.text = v; save(); renderAll(); }) }),
      bellButton(ev, true),
      el('button', { class: 'icon-btn del', text: '🗑', title: 'Delete',
        onclick: () => { state.events = state.events.filter((x) => x !== ev); save(); renderAll(); } })));
  }
  // Tasks due that day appear too, so the calendar shows the whole day.
  for (const task of state.tasks.filter((x) => x.due === selectedDay)) {
    list.append(el('li', { class: task.done ? 'done' : '' },
      el('input', { type: 'checkbox', checked: task.done,
        onchange: () => { task.done = !task.done; save(); renderAll(); } }),
      el('span', { class: 'text', text: task.text }),
      task.time ? el('span', { class: 'meta', text: formatTime(task.time) }) : null,
      el('span', { class: 'tag', text: 'Task' })));
  }
  if (!list.children.length) list.append(el('li', { class: 'muted', text: 'No events. Add one above.' }));
}

// ---------- notes ----------

let currentNoteId = null;

function setNoteStatus(text) {
  const s = $('noteStatus');
  if (s) s.textContent = text;
}

function renderNotes() {
  const q = $('noteSearch').value.trim().toLowerCase();
  const list = $('noteList'); list.replaceChildren();
  const notes = [...state.notes]
    .sort((a, b) => b.updated - a.updated)
    .filter((n) => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q));
  for (const n of notes) {
    list.append(el('li', { class: n.id === currentNoteId ? 'active' : '', onclick: () => openNote(n.id) },
      el('div', { class: 'n-title', text: n.title || n.body.split('\n')[0] || 'Untitled' }),
      el('div', { class: 'n-date', text: new Date(n.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) })));
  }
  const note = state.notes.find((n) => n.id === currentNoteId);
  $('notes').querySelector('.notes-editor').classList.toggle('disabled', !note);
  if (!note) { $('noteTitle').value = ''; $('noteBody').value = ''; setNoteStatus(''); }
}

function openNote(id) {
  currentNoteId = id;
  const note = state.notes.find((n) => n.id === id);
  $('noteTitle').value = note ? note.title : '';
  $('noteBody').value = note ? note.body : '';
  setNoteStatus('');
  renderNotes();
}

function onNoteEdit() {
  const note = state.notes.find((n) => n.id === currentNoteId);
  if (!note) return;
  note.title = $('noteTitle').value;
  note.body = $('noteBody').value;
  note.updated = Date.now();
  setNoteStatus('Saving…');
  save();
  renderNotes();
}

// ---------- reminder alerts (shown at the top of the widget) ----------

function renderAlerts(list) {
  const box = $('alerts');
  box.replaceChildren(...(list || []).map((a) => el('div', { class: 'alert' },
    el('span', { text: a.type === 'task' ? '✅' : '📅' }),
    el('div', { class: 'a-text' },
      el('div', { class: 'a-title', text: a.text }),
      el('div', { class: 'a-detail', text: a.detail })),
    el('button', { text: 'Snooze 10 min', onclick: () => api.snooze(a.key, 10) }),
    el('button', { text: '✕', title: 'Dismiss', onclick: () => api.dismiss(a.key) }))));
}

// ---------- wiring ----------

function renderAll() {
  renderTasks();
  renderCalendar();
  renderNotes();
}

async function init() {
  tickClock();
  // Line the updates up with the start of each second so the clock never lags.
  setTimeout(() => { tickClock(); setInterval(tickClock, 1000); }, 1000 - (Date.now() % 1000));

  fillRemindSelect($('taskRemind'), 0);
  fillRemindSelect($('eventRemind'), 15);
  api.onReminders(renderAlerts);
  api.activeReminders().then(renderAlerts);

  try {
    const data = await api.load();
    state = {
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      events: Array.isArray(data.events) ? data.events : [],
      notes: Array.isArray(data.notes) ? data.notes : [],
    };
  } catch (err) { console.error('Load failed', err); }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  $('hideBtn').addEventListener('click', () => api.hide());

  const pin = $('pinBtn');
  pin.classList.toggle('on', await api.getPinned());
  pin.addEventListener('click', () => {
    const on = !pin.classList.contains('on');
    pin.classList.toggle('on', on);
    api.setPinned(on);
  });

  // Tasks
  $('taskForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('taskText').value.trim();
    if (!text) return;
    const due = $('taskDue').value || null;
    state.tasks.push({ id: uid(), text, due, time: (due && $('taskTime').value) || null,
      remind: due ? toRemind($('taskRemind').value) : null, done: false, created: Date.now() });
    $('taskText').value = ''; $('taskDue').value = ''; $('taskTime').value = '';
    save(); renderAll();
  });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    taskFilter = c.dataset.filter;
    document.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === c));
    renderTasks();
  }));
  $('clearDone').addEventListener('click', () => {
    state.tasks = state.tasks.filter((x) => !x.done); save(); renderAll();
  });

  // Calendar
  $('prevMonth').addEventListener('click', () => { viewMonth.setMonth(viewMonth.getMonth() - 1); renderCalendar(); });
  $('nextMonth').addEventListener('click', () => { viewMonth.setMonth(viewMonth.getMonth() + 1); renderCalendar(); });
  $('monthLabel').addEventListener('click', () => {
    viewMonth = new Date(); viewMonth.setDate(1); selectedDay = todayStr(); renderCalendar();
  });
  $('eventForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('eventText').value.trim();
    if (!text) return;
    state.events.push({ id: uid(), date: selectedDay, time: $('eventTime').value || null, text,
      remind: toRemind($('eventRemind').value) });
    $('eventText').value = ''; $('eventTime').value = '';
    save(); renderAll();
  });

  // Notes
  $('newNote').addEventListener('click', () => {
    const note = { id: uid(), title: '', body: '', updated: Date.now() };
    state.notes.push(note);
    $('noteSearch').value = '';
    openNote(note.id);
    save();
    $('noteTitle').focus();
  });
  $('noteTitle').addEventListener('input', onNoteEdit);
  $('noteBody').addEventListener('input', onNoteEdit);
  $('noteSearch').addEventListener('input', renderNotes);
  $('deleteNote').addEventListener('click', () => {
    const note = state.notes.find((n) => n.id === currentNoteId);
    if (!note) return;
    const label = note.title || 'this note';
    // Inline confirm (no browser dialogs): click twice within 3 seconds.
    const btn = $('deleteNote');
    if (btn.dataset.armed !== currentNoteId) {
      btn.dataset.armed = currentNoteId;
      btn.textContent = `Delete "${label.slice(0, 20)}"?`;
      setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Delete'; }, 3000);
      return;
    }
    btn.dataset.armed = ''; btn.textContent = 'Delete';
    state.notes = state.notes.filter((n) => n !== note);
    currentNoteId = null;
    save(true); renderNotes();
  });

  // Open the most recent note so the editor is ready.
  const latest = [...state.notes].sort((a, b) => b.updated - a.updated)[0];
  if (latest) currentNoteId = latest.id;
  openNote(currentNoteId);

  // Refresh "today" highlights after midnight.
  let lastDay = todayStr();
  setInterval(() => { if (todayStr() !== lastDay) { lastDay = todayStr(); renderAll(); } }, 60 * 1000);

  renderAll();
}

init();
