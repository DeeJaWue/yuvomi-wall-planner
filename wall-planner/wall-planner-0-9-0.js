/**
 * Wall Planner 0.9.0 – interactive family wall calendar for Yuvomi (MIT)
 * Reads and writes through /api/v1 only (session of the signed-in account).
 * No innerHTML: everything is built with DOM methods, texts come from locales/*.json via textContent.
 * Settings and PIN: a locked note in Yuvomi. Board: only in this device's browser storage.
 * Mirror: live picture of the front camera, nothing is stored or sent.
 */
import { api } from '/api.js';
import * as i18n from '/i18n.js';

/* ---------- Language: texts in German or English, time format as set in Yuvomi ---------- */
const T = (key, params) => i18n.t(`extensions.wall-planner.${key}`, params);
const lang = () => (String(i18n.getLocale?.() || 'en').startsWith('de') ? 'de' : 'en');
const dateLocale = () => { const f = String(i18n.getFormatLocale?.() || ''); return f.startsWith(`${lang()}-`) ? f : { de: 'de-DE', en: 'en-GB' }[lang()]; };
const hour12 = () => i18n.getTimeFormat?.() === '12h';
const clockText = (h, m) => (hour12() ? `${h % 12 || 12}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}` : `${pad(h)}:${pad(m)}`);
const hm = (text) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(text || '')); return m ? clockText(Number(m[1]), Number(m[2])) : ''; };

// The installed version, taken from this file's name (wall-planner-X-Y-Z.js), so a release has nothing extra to change
const VERSION = (/wall-planner-(\d+)-(\d+)-(\d+)\.js/.exec(import.meta.url)?.slice(1) || []).join('.');

const REFRESH_MS = 60_000;
const UNDO_SECONDS = 8;
const BDAY_REFRESH_MS = 15 * 60_000; // fetch the whole birthday list only every 15 minutes
const WASTE_DAYS = 14;        // waste: look this far ahead, the next three are shown
const FAMILY_COLOR = '#57534E';
const ALLDAY_REMIND_HOUR = 9; // reference hour for reminders of all-day events
const NIGHT_WAKE_MS = 120_000; // after a tap: normal brightness for 2 minutes
const MAX_FACES = 4;          // this many people circles side by side, the rest as "+n"
const BOARD_KEY = 'wall-planner.board.v1'; // board drawing in browser storage
const BOARD_BASE = 1280;      // reference width of the stored coordinates
const BOARD_IDLE_MS = 5 * 60_000; // back to the main view when nobody touches it
const BOARD_BG = '#FFFFFF';
const BOARD_INK = '#1C1B19';
const BOARD_WIDTHS = [['thin', 4], ['medium', 9], ['thick', 18]];
const BOARD_ERASER = 44;
const MIRROR_SECONDS = 120;   // the mirror closes by itself
const BASE_W = 1280; const BASE_H = 800; // the layout is drawn for this size (11-inch tablet)
const UNIT_MAX = 1.75;       // large wall panels: enlarge everything up to this factor …
const UNIT_GROW = 0.7;       // … but slower than the screen grows, so that more entries fit as well
const GAP_MIN = 0.6; const CLOCK_MIN = 0.72; // small screens: spacing and clock shrink down to this, texts never do
// Breakpoints in units: room divided by text size, so larger system text switches earlier
const THREE_COLS = 840;      // below: two columns (Material's "expanded" width)
const SLIM_COL = 345;        // columns narrower than this: people below the title, birthdays and waste as one line at the bottom
const LOW_H = 640;           // below: the same line, and "tomorrow" folded
const SHORT_H = 620;         // below: PIN pad beside the text instead of below it
const WIDE_DLG = 820;        // from here: forms in two columns, settings with the sections on the left
const KB_LOW = 330;          // keyboard open and less height than this: dialog title and buttons share one row
const KB_MIN = 80;            // the on-screen keyboard counts as open from this many covered pixels
const KB_LEAVE_MS = 600;      // wait this long after the last text field before everything moves back
const DIALOG_IDLE_MS = 10 * 60_000; // a forgotten dialog closes by itself
const PIN_TRIES = 5;          // this many wrong attempts, then a short pause
const PIN_PAUSE_MS = 30_000;
const SUGGEST_WAIT_MS = 200;  // shopping: suggestions are fetched after this pause while typing
const SHOP_FREE_MS = 2 * 60_000; // shopping with PIN: once entered, more items can be added for this long
const SETTINGS_WAIT_MS = 8000; // no answer from Yuvomi for this long counts as not reachable
const SETTINGS_REFRESH_MS = 5 * 60_000;
const SETTINGS_CACHE = 'wall-planner.settings.v1'; // last state without the PIN, so the planner looks right even offline
const SETTINGS_RE = /wall-planner:1 (\{.*\})/;
const PIN_RE = /^PIN:\s*(\d{4}|\d{6})\s*$/m; // the PIN itself says how long it is, there is no extra setting
const PIN_SIZES = [4, 6];     // the first one is used for a new planner
const REMIND_CHOICES = ['none', '0', '15', '30', '60', '120', '1440'];

const DEFAULTS = {
  hidden: [], weather: true, shop: true, birthdays: true, waste: true, board: true, mirror: true,
  taskDays: 7, birthdayDays: 7, remind: '60', night: true, nightFrom: 22, nightTo: 6, nightLevel: 20, shopList: null,
  pinEvent: false, pinTask: false, pinShop: false, pinBirthday: false, // new entries that need the PIN
};
// Foreign or hand-edited values: accept only what is valid
function cleanSettings(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const out = { ...DEFAULTS, hidden: [] };
  ['weather', 'shop', 'birthdays', 'waste', 'board', 'mirror', 'night', 'pinEvent', 'pinTask', 'pinShop', 'pinBirthday'].forEach((k) => { if (typeof o[k] === 'boolean') out[k] = o[k]; });
  const int = (k, min, max) => { if (Number.isInteger(o[k]) && o[k] >= min && o[k] <= max) out[k] = o[k]; };
  int('taskDays', 1, 60); int('birthdayDays', 1, 60); int('nightFrom', 0, 23); int('nightTo', 0, 23); int('nightLevel', 0, 255); int('shopList', 1, Number.MAX_SAFE_INTEGER);
  if (REMIND_CHOICES.includes(o.remind)) out.remind = o.remind;
  if (Array.isArray(o.hidden)) out.hidden = [...new Set(o.hidden.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  return out;
}
const readLocal = (key) => { try { return JSON.parse(window.localStorage.getItem(key) || 'null'); } catch { return null; } };
const writeLocal = (key, value) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } };

const ICON = {
  plus: 'M12 5v14M5 12h14',
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z',
  del: 'M20 5H9l-7 7 7 7h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z M18 9l-6 6 M12 9l6 6',
  x: 'M6 6l12 12M18 6L6 18',
  chevron: 'M6 9l6 6 6-6',
  pen: 'M12 20h9 M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  mirror: 'M12 3a6.5 7.5 0 1 0 0 15a6.5 7.5 0 1 0 0-15Z M12 18v3 M8 21h8 M9.5 9.5l3-3',
  eraser: 'M7 21l-4.3-4.3a1.7 1.7 0 0 1 0-2.4L12.3 4.7a1.7 1.7 0 0 1 2.4 0l5 5a1.7 1.7 0 0 1 0 2.4L11 21Z M22 21H7 M6 11l8.5 8.5',
  back: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41',
  moon: 'M12 3a6 6 0 0 0 9 9a9 9 0 1 1-9-9Z',
  cloud: 'M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z',
  partly: 'M12 2v2 M4.93 4.93l1.41 1.41 M20 12h2 M19.07 4.93l-1.41 1.41 M15.95 12.65a4 4 0 0 0-5.93-4.13 M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z',
  rain: 'M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24 M16 14v6 M8 14v6 M12 16v6',
  snow: 'M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24 M8 15h.01 M8 19h.01 M12 17h.01 M12 21h.01 M16 15h.01 M16 19h.01',
  fog: 'M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24 M16 17H7 M17 21H9',
  storm: 'M6 16.33A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 0 9H17 M13 11l-3 5h4l-3 5',
};
const WEATHER_ICON = {
  sun: 'sun', 'sun-medium': 'sun', moon: 'moon',
  'cloud-sun': 'partly', 'cloud-moon': 'partly', 'sun-cloud': 'partly',
  cloud: 'cloud', cloudy: 'cloud',
  'cloud-rain': 'rain', 'cloud-drizzle': 'rain', 'cloud-rain-wind': 'rain', 'cloud-sun-rain': 'rain', 'cloud-moon-rain': 'rain',
  'cloud-snow': 'snow', snowflake: 'snow', 'cloud-hail': 'snow',
  'cloud-fog': 'fog', haze: 'fog',
  'cloud-lightning': 'storm', zap: 'storm',
};

// Yuvomi delivers the weather description as a WMO key ("wmo.61"); the texts are in locales/*.json
const WMO = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
const wxText = (desc) => {
  const m = /^wmo\.(\d+)$/.exec(String(desc || ''));
  return m ? (WMO.includes(Number(m[1])) ? T(`wmo.${m[1]}`) : '') : String(desc || '');
};

/* ---------- small helpers ---------- */
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (key, n) => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
const shortDate = (key) => new Date(`${key}T12:00:00`)
  .toLocaleDateString(dateLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' }).replace(/\.?,/, '');
const weekdayShort = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short' }).replace('.', '');
const listOf = (res) => (Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []));
// Profile pictures as Yuvomi sends them: in the answer itself or as an address on the same server, nothing else
const PICTURE = /^(data:image\/(png|jpeg|webp);base64,|\/api\/v1\/people\/\d+\/avatar\?v=)/i;
const initialsOf = (name) => (name || '?').trim().charAt(0).toUpperCase();
// Text colour on a person's colour: white or near-black, whichever reads better (WCAG contrast)
const inkOn = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#FFFFFF';
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const n = parseInt(m[1], 16);
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.0627) ? '#FFFFFF' : '#141414';
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
// Sizes in CSS are multiples of --u: 1px up to 1280 × 800, more on larger screens (see fitSize)
const units = (n) => `calc(${n} * var(--u, 1px))`;
function icon(name, size = 24, width = 2) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', width);
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICON[name] || ICON.cloud);
  s.append(p);
  s.style.width = units(size); s.style.height = units(size);
  return s;
}
function plusButton(label, small, onClick, signal) {
  const b = el('button', small ? 'wp-plus wp-plus--sm' : 'wp-plus');
  b.type = 'button'; b.setAttribute('aria-label', label);
  b.append(icon('plus', small ? 20 : 24));
  b.addEventListener('click', onClick, { signal });
  return b;
}
function errorText(err) {
  if (!err) return T('err.unknown');
  if (err.status === 403) return T('err.denied');
  if (err.status === 0 || err.message === 'offline') return T('err.offline');
  return err.message || `HTTP ${err.status}`;
}

/* ---------- Module ---------- */
export async function render(container, context) {
  const signal = context?.signal;
  if (signal?.aborted) return;
  const params = new URLSearchParams(window.location.search);
  const myId = Number(context?.user?.id) || 0;
  let cfg = cleanSettings(readLocal(SETTINGS_CACHE)); // valid settings; until the note has been read: the last known state

  const state = {
    users: [], events: [], tasks: [], shopLists: [], shopList: null, shopItems: [], birthdays: [], birthdaysAt: 0, waste: [], weather: null, view: null,
    errors: {}, hidden: new Set(), inflight: new Set(), pending: null, tomorrow: null, side: 'tasks', modal: null,
    loading: false, reload: false, ready: false, lastOk: Date.now(), netFail: false,
  };
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
  const every = (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; };
  const stop = (id) => { clearTimeout(id); clearInterval(id); timers.delete(id); };

  /* ---------- Skeleton ---------- */
  const typing = { on: false, width: 0, shift: 0 }; // on-screen keyboard, see below
  const root = el('div', 'wp');
  root.lang = lang(); root.classList.toggle('wp--12h', hour12());
  if (params.has('kiosk')) root.classList.add('wp--kiosk');

  const head = el('header', 'wp-head');
  const clock = el('div', 'wp-clock');
  const timeEl = el('div', 'wp-time');
  const dayBox = el('div', 'wp-daybox');
  const dayEl = el('div', 'wp-day'); const dateEl = el('div', 'wp-date');
  dayBox.append(dayEl, dateEl); clock.append(timeEl, dayBox);
  const wx = el('div', 'wp-wx');
  const statusEl = el('div', 'wp-status'); statusEl.setAttribute('role', 'status'); statusEl.hidden = true;
  const nav = el('nav', 'wp-nav'); nav.setAttribute('aria-label', T('nav.label'));
  const navButton = (label, onClick) => {
    const b = el('button', 'wp-nav-btn'); b.type = 'button';
    const pic = el('span', 'wp-nav-pic'); b.append(pic, el('span', 'wp-nav-lbl', label));
    b.addEventListener('click', onClick, { signal });
    nav.append(b);
    return { b, pic };
  };
  const navBoard = navButton(T('board.title'), () => openBoard());
  const navMirror = navButton(T('mirror.title'), () => openMirror());
  navMirror.pic.append(icon('mirror'));
  const navGear = el('button', 'wp-nav-btn wp-nav-gear'); navGear.type = 'button'; navGear.setAttribute('aria-label', T('set.title'));
  navGear.append(icon('gear', 26)); navGear.addEventListener('click', () => openGear(), { signal }); nav.append(navGear);
  const headRight = el('div', 'wp-head-right');
  headRight.append(wx, nav);
  head.append(clock, headRight);

  const grid = el('main', 'wp-grid');
  // Column 1: today + tomorrow
  const col1 = el('section', 'wp-col');
  const cToday = el('div', 'wp-card wp-card--today');
  const hToday = el('div', 'wp-card-head'); // Events that do not fit: says how many, a tap scrolls to them
  const todayMore = el('button', 'wp-more'); todayMore.type = 'button'; todayMore.hidden = true;
  const todayMoreText = el('span'); todayMore.append(todayMoreText, icon('chevron', 20));
  todayMore.addEventListener('click', () => { const next = hiddenToday()[0]; if (!next) return; lToday.scrollTop += next.getBoundingClientRect().top - lToday.getBoundingClientRect().top; next.focus({ preventScroll: true }); }, { signal });
  hToday.append(el('h2', null, T('today')), todayMore, plusButton(T('event.add'), false, () => withPin('pinEvent', T('event.new'), openEvent), signal));
  const lToday = el('div', 'wp-scroll');
  cToday.append(hToday, lToday);
  const cTomorrow = el('div', 'wp-card wp-card--tm');
  const tmToggle = el('button', 'wp-tm-toggle'); tmToggle.type = 'button';
  const tmTitle = el('span', 'wp-tm-label'); const tmHint = el('span', 'wp-tm-hint');
  const tmChevron = icon('chevron', 22); tmChevron.classList.add('wp-tm-chev');
  const tmCount = el('span', 'wp-tm-count'); tmCount.setAttribute('aria-hidden', 'true'); // narrow columns: only the number
  tmHint.append(el('span', 'wp-tm-long'), tmCount, tmChevron); tmToggle.append(tmTitle, tmHint);
  tmToggle.addEventListener('click', () => { state.tomorrow = !tomorrowOpen(); drawEvents(); }, { signal });
  const lTomorrow = el('div', 'wp-scroll');
  cTomorrow.append(tmToggle, lTomorrow);
  col1.append(cToday, cTomorrow);
  // Two columns and little height: tasks and shopping share a tile, a switch in its head changes between them
  const sides = [];
  function sideSwitch() {
    const seg = el('div', 'wp-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', T('side.label'));
    [['tasks', 'tasks.title'], ['shop', 'shop.title']].forEach(([key, label]) => {
      const b = el('button', 'wp-seg-btn', T(label)); b.type = 'button';
      b.addEventListener('click', () => { state.side = key; drawSide(); sides.find((x) => x.key === key && x.seg !== seg)?.b.focus({ preventScroll: true }); }, { signal });
      sides.push({ key, b, seg }); seg.append(b);
    });
    return seg;
  }
  function drawSide() {
    grid.classList.toggle('is-shop', state.side === 'shop' && cfg.shop);
    sides.forEach(({ key, b }) => b.setAttribute('aria-pressed', String(key === (cfg.shop ? state.side : 'tasks'))));
    [lTasks, lShop].forEach(markOverflow);
  }
  // Column 2: tasks
  const col2 = el('section', 'wp-col wp-col--mid');
  // "New on the board" tile: visible only until somebody confirms the new drawing with "Seen"
  const cShot = el('div', 'wp-card wp-shot-card'); cShot.hidden = true;
  const hShot = el('div', 'wp-shot-head');
  const shotWhen = el('span', 'wp-shot-when');
  const shotSeen = el('button', 'wp-btn-sec wp-shot-seen', T('board.seen')); shotSeen.type = 'button'; shotSeen.setAttribute('aria-label', T('board.seenAria'));
  shotSeen.addEventListener('click', () => markSeen(), { signal });
  hShot.append(el('h2', null, T('board.title')), el('span', 'wp-shot-new', T('board.new')), shotWhen, shotSeen);
  const shotBtn = el('button', 'wp-shot'); shotBtn.type = 'button'; shotBtn.setAttribute('aria-label', T('board.openNew'));
  const shotCv = el('canvas', 'wp-shot-cv'); shotCv.setAttribute('aria-hidden', 'true'); shotBtn.append(shotCv);
  shotBtn.addEventListener('click', () => openBoard(), { signal });
  cShot.append(hShot, shotBtn);
  const cTasks = el('div', 'wp-card wp-card--grow');
  const hTasks = el('div', 'wp-card-head'); hTasks.append(el('h2', null, T('tasks.title')), sideSwitch(), plusButton(T('tasks.add'), false, () => withPin('pinTask', T('tasks.new'), openTask), signal));
  const lTasks = el('div', 'wp-scroll');
  cTasks.append(hTasks, lTasks);
  col2.append(cShot, cTasks);
  // Column 3: shopping, birthdays, waste
  const col3 = el('section', 'wp-col');
  const cShop = el('div', 'wp-card wp-card--grow');
  const hShop = el('div', 'wp-card-head'); const shopCount = el('span', 'wp-count');
  hShop.append(el('h2', null, T('shop.title')), sideSwitch(), shopCount);
  const shopAdd = el('div', 'wp-shop-add');
  const shopLbl = el('label', 'wp-sr', T('shop.add')); shopLbl.htmlFor = 'wp-shop-new';
  const shopInput = el('input', 'wp-shop-input'); shopInput.id = 'wp-shop-new'; shopInput.placeholder = T('shop.placeholder'); shopInput.autocomplete = 'off';
  const shopHints = el('div', 'wp-shop-hints'); shopHints.id = 'wp-shop-hints'; shopHints.hidden = true; shopHints.setAttribute('role', 'listbox'); shopHints.setAttribute('aria-label', T('shop.hints'));
  [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-expanded', 'false'], ['aria-controls', shopHints.id]].forEach(([k, v]) => shopInput.setAttribute(k, v));
  shopInput.addEventListener('input', askHints, { signal });
  shopInput.addEventListener('keydown', shopKey, { signal });
  shopInput.addEventListener('blur', () => hideHints(), { signal });
  shopHints.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // keeps the field active and the keyboard open
  shopAdd.append(shopLbl, shopInput, plusButton(T('shop.add'), false, () => submitShopItem(), signal), shopHints);
  const lShop = el('div', 'wp-shop-list');
  cShop.append(hShop, shopAdd, lShop);
  const small = el('div', 'wp-small-row');
  const cBday = el('div', 'wp-card wp-card--small');
  const hBday = el('div', 'wp-card-head'); hBday.append(el('h2', null, T('bday.title')), plusButton(T('bday.add'), true, () => withPin('pinBirthday', T('bday.new'), openBday), signal));
  const lBday = el('div', 'wp-scroll wp-bd-list');
  cBday.append(hBday, lBday);
  const cWaste = el('div', 'wp-card wp-card--small');
  const lWaste = el('div', 'wp-scroll');
  cWaste.append(el('h2', null, T('waste.title')), lWaste);
  small.append(cBday, cWaste);
  col3.append(cShop, small);
  grid.append(col1, col2, col3);

  const layout = { low: false, strip: false, unit: 1 };
  // Settings: whatever is switched off disappears, the rest uses the space
  function applySettings() {
    wx.hidden = !cfg.weather; navBoard.b.hidden = !cfg.board; navMirror.b.hidden = !cfg.mirror;
    cShop.hidden = !cfg.shop; cBday.hidden = !cfg.birthdays; cWaste.hidden = !cfg.waste;
    small.hidden = !cfg.birthdays && !cfg.waste; small.classList.toggle('is-single', cfg.birthdays !== cfg.waste); small.classList.toggle('is-tall', !cfg.shop && !layout.strip);
    const home = layout.strip ? grid : col3; if (small.parentNode !== home) home.append(small); // only when it changes: keeps scroll position and focus
    col3.hidden = !cfg.shop && (small.hidden || layout.strip); grid.classList.toggle('is-two', col3.hidden);
    drawSide();
    [['weather', 'weather'], ['shop', 'shopping'], ['birthdays', 'birthdays'], ['waste', 'waste']].forEach(([k, e]) => { if (!cfg[k]) delete state.errors[e]; });
  }

  const layer = el('div', 'wp-layer'); // dialogs, undo, messages
  const probe = el('div', 'wp-probe', 'x'); probe.setAttribute('aria-hidden', 'true'); // see textScale
  root.append(head, grid, statusEl, layer, probe);
  container.replaceChildren(root);
  fitSize();
  [lToday, lTomorrow, lTasks, lShop, lBday].forEach((l) => l.addEventListener('scroll', () => markOverflow(l), { signal, passive: true }));
  // Check the "more below" fade again when the size changes (window, font, folding "tomorrow")
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver((entries) => entries.forEach((en) => markOverflow(en.target)));
    [lToday, lTomorrow, lTasks, lShop, lBday].forEach((l) => ro.observe(l));
    // Header: as many forecast days as fit; board tile: redraw at the new size
    const ro2 = new ResizeObserver(() => { fitHead(); fitBirthdays(); drawShot(); });
    ro2.observe(head); ro2.observe(shotBtn); ro2.observe(col3);
    const ro3 = new ResizeObserver(fitSize); ro3.observe(root); ro3.observe(probe);
    signal?.addEventListener('abort', () => { ro.disconnect(); ro2.disconnect(); ro3.disconnect(); });
  }

  /* ---------- Screen size ----------
     Landscape tablets and wall panels from 8 inches, also inside a frame (Home Assistant). Only the room the planner really has counts,
     not the device. All sizes in CSS are multiples of three units, so the proportions stay the same:
     --u texts and tap areas (never below 1px), --g spacing, --c clock and header. They change without steps; only the arrangement has breakpoints. */
  // Larger text: from the browser's font size (root) or enlarged by the system while painting (zoom, Android)
  function textScale() {
    const clamp = (n) => (n > 1 ? Math.min(n, 1.6) : 1);
    return { root: clamp(parseFloat(getComputedStyle(document.documentElement).fontSize) / 16), zoom: clamp(probe.offsetHeight / 100) };
  }
  function fitSize() {
    if (typing.on) return; // the on-screen keyboard is not a new screen size
    const w = root.clientWidth; const h = root.clientHeight;
    if (!w || !h) return;
    const text = textScale(); const larger = text.root * text.zoom;
    const k = Math.min(w / BASE_W, h / BASE_H);
    const size = k > 1 ? Math.min(1 + (k - 1) * UNIT_GROW, UNIT_MAX) : k;
    const u = Math.max(1, size) * text.root;
    const g = Math.max(GAP_MIN, size / larger);
    const px = (n) => `${Math.round(n * 1000) / 1000}px`;
    root.style.setProperty('--u', px(u)); root.style.setProperty('--g', px(g)); root.style.setProperty('--c', px(Math.max(CLOCK_MIN, size / larger)));
    root.style.setProperty('--h', `${h}px`);
    const W = w / (u * text.zoom); const H = h / (u * text.zoom); // room in units
    const duo = W < THREE_COLS; const low = H < LOW_H; const n = duo ? 2 : 3;
    const slim = (w - 48 * g - (n - 1) * 20 * g) / n / (u * text.zoom) < SLIM_COL;
    const is = { 'is-duo': duo, 'is-low': low, 'is-slim': slim, 'is-short': H < SHORT_H, 'is-wide': W >= WIDE_DLG };
    Object.entries(is).forEach(([name, on]) => root.classList.toggle(name, on));
    layout.unit = u * text.zoom;
    const strip = duo || low || slim;
    const changed = layout.low !== low || layout.strip !== strip;
    layout.low = low; layout.strip = strip;
    small.classList.toggle('is-strip', layout.strip);
    if (changed) { applySettings(); drawEvents(); }
    fitHead(); fitBirthdays();
  }

  /* ---------- Clock ---------- */
  function drawClock() {
    const now = new Date();
    const [clockNow, half] = clockText(now.getHours(), now.getMinutes()).split(' ');
    timeEl.textContent = clockNow; if (half) timeEl.append(el('span', 'wp-ampm', half));
    dayEl.textContent = now.toLocaleDateString(dateLocale(), { weekday: 'long' });
    dateEl.textContent = now.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
    drawStatus();
    drawNight();
  }
  /* Night: only the display brightness drops (Fully Kiosk, JavaScript interface); the design stays the same.
     Without Fully Kiosk (desktop browser) nothing happens. A tap raises the brightness for 2 minutes. */
  const fully = (typeof window.fully === 'object' && window.fully && typeof window.fully.setScreenBrightness === 'function') ? window.fully : null;
  let wakeUntil = 0;
  let dimmed = false; // only reset what the planner dimmed itself
  function isNight(h) {
    if (!cfg.night) return false;
    const from = cfg.nightFrom; const to = cfg.nightTo;
    return from > to ? (h >= from || h < to) : (h >= from && h < to);
  }
  function setDim(on) {
    if (!fully || dimmed === on) return;
    try { fully.setScreenBrightness(on ? cfg.nightLevel : -1); dimmed = on; } catch { /* interface off: do nothing */ }
  }
  function drawNight() { setDim(isNight(new Date().getHours()) && Date.now() > wakeUntil); }
  root.addEventListener('pointerdown', () => {
    if (!isNight(new Date().getHours())) return;
    wakeUntil = Date.now() + NIGHT_WAKE_MS; setDim(false); later(drawNight, NIGHT_WAKE_MS + 500);
  }, { signal, capture: true });
  signal?.addEventListener('abort', () => { if (fully && dimmed) { try { fully.setScreenBrightness(-1); } catch { /* does not matter */ } } });
  function drawStatus() {
    const stale = state.ready && Date.now() - state.lastOk > 5 * 60_000;
    statusEl.hidden = !stale;
    if (stale) statusEl.textContent = T('stale', { time: clockText(new Date(state.lastOk).getHours(), new Date(state.lastOk).getMinutes()) });
  }
  /* Loading placeholders and the hint that there is more */
  function skeleton(list, n) {
    list.replaceChildren(); list.setAttribute('aria-busy', 'true');
    for (let i = 0; i < n; i += 1) { const s = el('div', 'wp-skel'); s.setAttribute('aria-hidden', 'true'); list.append(s); }
  }
  function markOverflow(list) {
    const more = list.scrollHeight - list.clientHeight - list.scrollTop > 4;
    list.classList.toggle('is-clipped', more);
    if (list === lToday) drawTodayMore();
  }
  // Events of today that end below the visible part of the list
  function hiddenToday() {
    const end = lToday.getBoundingClientRect().bottom + 4;
    return [...lToday.querySelectorAll('.wp-ev')].filter((e) => e.getBoundingClientRect().bottom > end);
  }
  function drawTodayMore() {
    const n = hiddenToday().length;
    todayMore.hidden = !n;
    if (!n) return;
    const text = T('event.more', { count: n }); if (todayMoreText.textContent === text) return;
    todayMoreText.textContent = text; todayMore.setAttribute('aria-label', T('event.moreAria', { count: n }));
  }
  // One person in a circle: the profile picture with an edge in their colour; without a picture (or if it cannot be read) the first letter
  function fillFace(circle, u) {
    const color = userColor(u); circle.style.background = color; circle.style.color = inkOn(color);
    const src = pictureOf(u);
    if (!src) { circle.textContent = initialsOf(u.display_name); return; }
    const img = el('img', 'wp-face-pic'); img.alt = ''; img.decoding = 'sync'; img.draggable = false;
    img.addEventListener('error', () => { circle.textContent = initialsOf(u.display_name); }, { signal });
    img.src = src; circle.replaceChildren(img);
  }
  // People as circles in their Yuvomi colour, slightly overlapping; nobody assigned = "F" (family)
  function avatars(who, size) {
    const wrap = el('span', size === 'sm' ? 'wp-faces wp-faces--sm' : 'wp-faces');
    wrap.setAttribute('aria-hidden', 'true');
    const face = (txt, color, extra) => { const a = el('span', extra ? `wp-face ${extra}` : 'wp-face', txt); a.style.background = color; a.style.color = inkOn(color); wrap.append(a); };
    if (!who.length) { face(T('family.initial'), FAMILY_COLOR); return wrap; }
    const shown = who.length > MAX_FACES ? who.slice(0, MAX_FACES - 1) : who;
    shown.forEach((u) => { const a = el('span', 'wp-face'); fillFace(a, u); wrap.append(a); });
    if (shown.length < who.length) face(`+${who.length - shown.length}`, FAMILY_COLOR, 'wp-face--more');
    return wrap;
  }
  // "Anna", "Anna & Ben", "Anna, Ben & Cleo", "Everyone" (whole family), "Family" (nobody assigned)
  const isEveryone = (who) => { const all = people(); return all.length > 1 && all.every((p) => who.some((u) => u.id === p.id)); };
  function namesOf(who) {
    if (!who.length) return T('family.name');
    if (isEveryone(who)) return T('family.all');
    const n = who.map((u) => u.display_name);
    return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`;
  }

  /* ---------- People ---------- */
  // Selectable is whoever is not hidden in the settings; assigned people always stay visible
  const people = () => state.users.filter((u) => !cfg.hidden.includes(u.id));
  const userColor = (u) => u?.color || u?.avatar_color || FAMILY_COLOR;
  // The family list is the newest source; only people who are not in it bring their own picture
  const pictureOf = (u) => { const src = (state.users.find((p) => p.id === u.id) || u).avatar_data; return PICTURE.test(src || '') ? src : ''; };
  // Order as in the family (Yuvomi dashboard), not as assigned
  const rankOf = (u) => { const i = state.users.findIndex((p) => p.id === u.id); return i < 0 ? state.users.length : i; };
  const realAssignees = (list) => (Array.isArray(list) ? list.filter(Boolean).sort((a, b) => rankOf(a) - rankOf(b)) : []);

  /* ---------- Weather ---------- */
  function drawWeather() {
    wx.replaceChildren();
    const w = state.weather;
    if (!w) { if (state.errors.weather) wx.append(el('div', 'wp-err', `${T('set.weather')}: ${state.errors.weather}`)); return; }
    const now = el('div', 'wp-wx-now');
    now.append(icon(WEATHER_ICON[w.current?.icon] || 'cloud', 44, 1.6));
    const t = el('div');
    const line = el('div', 'wp-wx-line');
    line.append(el('span', 'wp-wx-temp', `${Math.round(w.current?.temp ?? 0)}°`));
    if (w.today) line.append(el('span', 'wp-wx-range', `${Math.round(w.today.temp_min)}° / ${Math.round(w.today.temp_max)}°`));
    t.append(line, el('div', 'wp-wx-desc', wxText(w.current?.desc)));
    t.className = 'wp-wx-txt';
    now.append(t);
    const fc = el('div', 'wp-fc');
    (w.forecast || []).filter((d) => d.date > dayKey(new Date())).slice(0, 4).forEach((d) => {
      const box = el('div', 'wp-fc-day');
      const ic = icon(WEATHER_ICON[d.icon] || 'cloud');
      ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', wxText(d.desc)); ic.removeAttribute('aria-hidden');
      const line2 = el('div', 'wp-fc-line');
      line2.append(ic, el('span', 'wp-fc-temp', `${Math.round(d.temp_min)}° / ${Math.round(d.temp_max)}°`));
      box.append(el('div', 'wp-fc-name', weekdayShort(d.date)), line2);
      fc.append(box);
    });
    wx.append(now, fc);
    fitHead();
  }
  // Header: what does not fit disappears, the least important first (forecast days, today's range, description)
  function fitHead() {
    wx.classList.remove('is-less', 'is-least', 'is-gone');
    fitForecast();
    const now = wx.querySelector('.wp-wx-now');
    const over = () => now && now.getBoundingClientRect().right > nav.getBoundingClientRect().left - 6;
    if (over()) wx.classList.add('is-less');
    if (over()) wx.classList.add('is-least');
    if (over()) wx.classList.add('is-gone');
  }
  function fitForecast() {
    const fc = wx.querySelector('.wp-fc');
    if (!fc) return;
    const days = [...fc.children];
    days.forEach((d) => { d.hidden = false; });
    while (days.length && fc.scrollWidth > fc.clientWidth + 1) days.pop().hidden = true;
  }

  /* ---------- Events ---------- */
  // Imported events may have no time and still not be marked as all-day
  const isAllDay = (e) => !!e.all_day || !/T\d/.test(String(e.start_datetime || ''));
  function eventsOn(day) {
    return state.events.filter((e) => {
      const s = String(e.start_datetime || '').slice(0, 10);
      const end = String(e.end_datetime || e.start_datetime || '').slice(0, 10);
      return s && s <= day && day <= (end || s);
    }).map((e) => {
      const s = String(e.start_datetime).slice(0, 10);
      const allDay = isAllDay(e) || s < day;
      const who = realAssignees(e.assigned_users);
      return {
        time: allDay ? T('allDay') : hm(String(e.start_datetime).slice(11, 16)), sort: String(e.start_datetime).slice(11, 16),
        allDay, title: e.title, raw: e,
        who: namesOf(who),
        family: !who.length || isEveryone(who), people: who,
      };
    }).sort((a, b) => (a.allDay === b.allDay ? a.sort.localeCompare(b.sort) : (a.allDay ? -1 : 1)));
  }
  function tomorrowOpen() { return state.tomorrow ?? !layout.low; } // little height: folded until somebody opens it
  function drawEvents() {
    const today = dayKey(new Date());
    const tomorrow = addDays(today, 1);
    if (!state.ready) { skeleton(lToday, 3); skeleton(lTomorrow, 2); tmTitle.textContent = `${T('tomorrow')} · ${shortDate(tomorrow)}`; return; }
    lToday.replaceChildren(); lToday.removeAttribute('aria-busy');
    if (state.errors.calendar) lToday.append(el('div', 'wp-err', `${T('calendar')}: ${state.errors.calendar}`));
    const evToday = eventsOn(today);
    if (!evToday.length && !state.errors.calendar) lToday.append(el('div', 'wp-empty', T('event.noneToday')));
    evToday.forEach((e) => {
      const row = el('button', e.family ? 'wp-ev wp-ev--fam' : 'wp-ev'); row.type = 'button';
      row.setAttribute('aria-label', T('event.aria', { title: e.title, time: e.time, who: e.who }));
      const body = el('div', 'wp-ev-body');
      body.append(el('div', 'wp-ev-title', e.title), el('div', 'wp-ev-who', e.who));
      row.append(el('div', e.allDay ? 'wp-ev-time wp-ev-time--ad' : 'wp-ev-time', e.time), body, avatars(e.people));
      row.addEventListener('click', () => openEventDetail(e.raw), { signal });
      lToday.append(row);
    });
    markOverflow(lToday);
    const evTm = eventsOn(tomorrow);
    tmTitle.textContent = `${T('tomorrow')} · ${shortDate(tomorrow)}`;
    tmHint.firstChild.textContent = T('event.count', { count: evTm.length }); tmCount.textContent = evTm.length;
    const open = tomorrowOpen();
    tmToggle.classList.toggle('is-open', open);
    tmToggle.setAttribute('aria-expanded', String(open));
    cTomorrow.classList.toggle('is-few', !open || evTm.length < 2);
    lTomorrow.replaceChildren(); lTomorrow.removeAttribute('aria-busy');
    if (!open) { markOverflow(lToday); markOverflow(lTomorrow); return; }
    if (!evTm.length) lTomorrow.append(el('div', 'wp-empty', T('event.noneTomorrow')));
    evTm.forEach((e) => {
      const row = el('button', 'wp-tm'); row.type = 'button';
      row.setAttribute('aria-label', T('event.aria', { title: e.title, time: `${T('tomorrow')} ${e.time}`, who: e.who }));
      row.append(el('div', 'wp-tm-time', e.time), el('div', 'wp-tm-title', e.title), avatars(e.people, 'sm'));
      row.addEventListener('click', () => openEventDetail(e.raw), { signal });
      lTomorrow.append(row);
    });
    markOverflow(lToday); markOverflow(lTomorrow);
  }

  /* ---------- Tasks ---------- */
  function drawTasks() {
    const today = dayKey(new Date());
    const limit = addDays(today, cfg.taskDays);
    const groups = [
      { key: 'over', label: T('tasks.over'), items: [] },
      { key: 'today', label: T('today'), items: [] },
      { key: 'next', label: T('tasks.next'), items: [] },
      { key: 'none', label: T('tasks.undated'), items: [] },
    ];
    state.tasks.forEach((t) => {
      if (t.status === 'done' || t.archived_at || t.parent_task_id || state.hidden.has(`t:${t.id}`)) return;
      const due = t.due_date ? String(t.due_date).slice(0, 10) : '';
      if (!due) groups[3].items.push(t);
      else if (due < today) groups[0].items.push(t);
      else if (due === today) groups[1].items.push(t);
      else if (due <= limit) groups[2].items.push(t);
    });
    const byDue = (a, b) => `${a.due_date || ''}${a.due_time || ''}`.localeCompare(`${b.due_date || ''}${b.due_time || ''}`);
    if (!state.ready) { skeleton(lTasks, 5); return; }
    lTasks.replaceChildren(); lTasks.removeAttribute('aria-busy');
    if (state.errors.tasks) lTasks.append(el('div', 'wp-err', `${T('tasks.title')}: ${state.errors.tasks}`));
    let any = false;
    groups.forEach((g) => {
      if (!g.items.length) return;
      any = true;
      lTasks.append(el('div', g.key === 'over' ? 'wp-grp wp-grp--over' : 'wp-grp', g.label));
      g.items.sort(byDue).forEach((t) => lTasks.append(taskRow(t, g.key)));
    });
    if (!any && !state.errors.tasks) lTasks.append(el('div', 'wp-empty', T('tasks.none')));
    markOverflow(lTasks);
  }
  function taskRow(t, group) {
    const who = realAssignees(t.assigned_users);
    const names = namesOf(who);
    const due = t.due_date ? String(t.due_date).slice(0, 10) : '';
    let when = '';
    if (group === 'over') when = T('tasks.since', { date: shortDate(due) });
    else if (group === 'next') when = shortDate(due);
    if (t.due_time) when = [when, hm(t.due_time)].filter(Boolean).join(' ');
    const row = el('div', 'wp-task');
    const check = el('button', 'wp-check'); check.type = 'button'; check.setAttribute('aria-label', T('checkOff', { title: t.title }));
    check.addEventListener('click', () => {
      if (who.length === 1) completeTask(t, who[0]);
      else openWho(t);
    }, { signal });
    const body = el('div', 'wp-task-body');
    body.append(el('div', 'wp-task-title', t.title), el('div', 'wp-task-meta', [when, names].filter(Boolean).join(' · ')));
    row.append(check, body, avatars(who));
    return row;
  }
  function completeTask(t, person) {
    startPending({
      key: `t:${t.id}`,
      text: person ? T('tasks.doneBy', { title: t.title, name: person.display_name }) : T('tasks.done', { title: t.title }),
      commit: (opts) => api.patch(`/tasks/${t.id}/status`, { status: 'done', done_by_user_id: person ? person.id : null }, opts),
    });
  }

  /* ---------- Shopping ---------- */
  function drawShop() {
    const open = state.shopItems.filter((i) => !i.is_checked && !state.hidden.has(`s:${i.id}`));
    shopCount.textContent = state.shopList ? T('shop.open', { count: open.length }) : '';
    if (!state.ready) { skeleton(lShop, 4); return; }
    lShop.replaceChildren(); lShop.removeAttribute('aria-busy');
    if (state.errors.shopping) lShop.append(el('div', 'wp-err', `${T('shop.title')}: ${state.errors.shopping}`));
    if (!open.length && !state.errors.shopping) lShop.append(el('div', 'wp-empty', T(state.shopList ? 'shop.empty' : 'shop.noList')));
    open.forEach((i) => {
      const b = el('button', 'wp-shop-item'); b.type = 'button'; b.setAttribute('aria-label', T('checkOff', { title: i.name }));
      const box = el('span', 'wp-box'); box.setAttribute('aria-hidden', 'true');
      b.append(box, el('span', 'wp-shop-name', i.name));
      if (i.quantity) b.append(el('span', 'wp-shop-qty', i.quantity));
      b.addEventListener('click', () => startPending({
        key: `s:${i.id}`,
        text: T('shop.done', { title: i.name }),
        commit: (opts) => api.patch(`/shopping/items/${i.id}`, { is_checked: true }, opts),
      }), { signal });
      lShop.append(b);
    });
    markOverflow(lShop); fitBirthdays();
  }
  /* Suggestions: earlier items that begin with the typed text, newest first. Yuvomi knows them with their category.
     A tap adds the item at once. */
  let hints = []; // last answer of Yuvomi: { name, category, quantity }
  let hintTimer = null;
  let hintAsk = 0; // only the answer to the latest question counts
  const fetchHints = async (text) => listOf(await api.get(`/shopping/suggestions?q=${encodeURIComponent(text)}`, { signal })).filter((h) => h && typeof h.name === 'string' && h.name.trim());
  function askHints() {
    if (hintTimer) stop(hintTimer);
    const ask = hintAsk += 1; const text = shopInput.value.trim();
    if (!text) { hideHints(); return; }
    hintTimer = later(async () => {
      hintTimer = null;
      let found = [];
      try { found = await fetchHints(text); } catch { /* typing works without suggestions */ }
      if (ask !== hintAsk || signal?.aborted || document.activeElement !== shopInput) return;
      hints = found; drawHints();
    }, SUGGEST_WAIT_MS);
  }
  function hideHints() {
    if (hintTimer) { stop(hintTimer); hintTimer = null; }
    hintAsk += 1;
    if (shopHints.hidden) return;
    shopHints.hidden = true; shopHints.replaceChildren();
    shopInput.setAttribute('aria-expanded', 'false'); shopInput.removeAttribute('aria-activedescendant');
    fitKeyboard();
  }
  function drawHints() {
    if (!hints.length) { hideHints(); return; }
    shopHints.replaceChildren(...hints.map((h, i) => {
      const b = el('button', 'wp-shop-hint', h.name); b.type = 'button'; b.id = `wp-shop-hint-${i}`; b.tabIndex = -1;
      b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false');
      b.addEventListener('click', () => takeHint(h), { signal });
      return b;
    }));
    shopHints.hidden = false; shopHints.scrollTop = 0;
    shopInput.setAttribute('aria-expanded', 'true'); shopInput.removeAttribute('aria-activedescendant');
    fitHints(root.getBoundingClientRect().bottom); fitKeyboard();
  }
  // The list ends above the lower edge or the keyboard; what does not fit can be scrolled to
  function fitHints(bottom) { shopHints.style.maxHeight = `${Math.max(0, Math.floor(bottom - shopHints.getBoundingClientRect().top - 8))}px`; }
  function takeHint(h) { shopInput.value = h.name; submitShopItem(); }
  function shopKey(e) {
    if (e.isComposing) return;
    const all = [...shopHints.children]; const at = all.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    if (e.key === 'Enter') { if (at >= 0) takeHint(hints[at]); else submitShopItem(); return; }
    if (!all.length) return;
    if (e.key === 'Escape') { e.preventDefault(); hideHints(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? (at + 1) % all.length : (at <= 0 ? all.length : at) - 1;
    all.forEach((b, i) => b.setAttribute('aria-selected', String(i === next)));
    all[next].scrollIntoView({ block: 'nearest' }); shopInput.setAttribute('aria-activedescendant', all[next].id);
  }
  // Category of the last item with this name. Also asked for text typed in full: Yuvomi suggests the category of the
  // newest item, so one "Milk" without a category would spoil the suggestion from then on.
  async function lastCategory(name) {
    const find = (all) => all.find((h) => h.name === name) || all.find((h) => h.name.toLowerCase() === name.toLowerCase());
    let hit = find(hints);
    if (!hit) { try { hit = find(await fetchHints(name)); } catch { /* then without a category */ } }
    return hit?.category || null;
  }

  // With PIN: the text stays in the field until the PIN was right
  let shopFreeUntil = 0;
  function submitShopItem() {
    hideHints();
    if (!shopInput.value.trim()) return;
    if (Date.now() < shopFreeUntil) { addShopItem(); return; }
    withPin('pinShop', T('shop.add'), (asked) => {
      if (asked) { shopFreeUntil = Date.now() + SHOP_FREE_MS; closeModal(); }
      addShopItem();
    });
  }
  async function addShopItem() {
    const name = shopInput.value.trim();
    if (!name) return;
    if (!state.shopList) { message(T('shop.noList')); return; }
    shopInput.value = '';
    try {
      const path = `/shopping/${state.shopList.id}/items`;
      const category = await lastCategory(name);
      try { await api.post(path, category ? { name, category } : { name }); } catch (err) {
        if (!category || err?.status !== 400) throw err;
        await api.post(path, { name }); // the category no longer exists
      }
      hints = [];
      await loadShopping(); drawShop();
    } catch (err) {
      shopInput.value = name;
      message(T('shop.notSaved', { error: errorText(err) }));
    }
  }

  /* ---------- Birthdays, waste ---------- */
  function relDay(key) {
    const today = dayKey(new Date());
    if (key === today) return T('rel.today');
    if (key === addDays(today, 1)) return T('rel.tomorrow');
    if (key === addDays(today, -1)) return T('rel.yesterday');
    return shortDate(key);
  }
  // Day of the birthday in a given year; 29 Feb counts as 28 Feb in normal years (same rule as Yuvomi)
  function bdayIn(year, birth) {
    const md = String(birth).slice(5, 10);
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return `${year}-${md === '02-29' && !leap ? '02-28' : md}`;
  }
  function birthdaysNear() {
    const today = dayKey(new Date());
    const from = addDays(today, -1); const to = addDays(today, cfg.birthdayDays);
    const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])].map(Number);
    const out = [];
    state.birthdays.forEach((b) => {
      if (!/^\d{4}-\d{2}-\d{2}/.test(String(b.birth_date || ''))) return;
      years.forEach((y) => {
        const key = bdayIn(y, b.birth_date);
        if (key < from || key > to) return;
        const age = y - Number(String(b.birth_date).slice(0, 4));
        out.push({ name: b.name, key, age: !b.year_unknown && age > 0 ? age : null });
      });
    });
    // What is still to come first, yesterday last
    return out.sort((x, y) => (x.key < today) - (y.key < today) || x.key.localeCompare(y.key) || String(x.name).localeCompare(String(y.name), lang()));
  }
  function drawBirthdays() {
    if (!state.ready) { skeleton(lBday, 2); return; }
    lBday.replaceChildren(); lBday.removeAttribute('aria-busy');
    if (state.errors.birthdays) { lBday.append(el('div', 'wp-err', state.errors.birthdays)); return; }
    const list = birthdaysNear();
    const today = dayKey(new Date());
    if (!list.length) lBday.append(el('div', 'wp-empty', T('bday.none', { count: cfg.birthdayDays })));
    list.forEach((b) => {
      const box = el('div', b.key < today ? 'wp-bd wp-bd--past' : 'wp-bd');
      const soon = b.key === today || b.key === addDays(today, 1);
      box.append(el('div', 'wp-bd-name', `${b.name}${b.age ? ` (${b.age})` : ''}`),
        el('div', soon ? 'wp-bd-when wp-bd-when--soon' : 'wp-bd-when', relDay(b.key)));
      lBday.append(box);
    });
    fitBirthdays();
  }
  // A short shopping list leaves room: the birthdays may use it
  function fitBirthdays() {
    lBday.style.maxHeight = '';
    if (layout.strip || !cfg.shop || !cfg.birthdays || !lShop.firstElementChild) { markOverflow(lBday); return; }
    const list = lShop.lastElementChild.getBoundingClientRect().bottom - lShop.firstElementChild.getBoundingClientRect().top;
    const spare = lShop.clientHeight - list - 8;
    if (spare > 0 && lBday.scrollHeight > lBday.clientHeight) lBday.style.maxHeight = `${Math.floor(lBday.clientHeight + spare)}px`;
    markOverflow(lBday); markOverflow(lShop);
  }
  function drawWaste() {
    if (!state.ready) { skeleton(lWaste, 2); return; }
    lWaste.replaceChildren(); lWaste.removeAttribute('aria-busy');
    if (state.errors.waste) { lWaste.append(el('div', 'wp-err', state.errors.waste)); return; }
    const today = dayKey(new Date());
    const list = state.waste.filter((w) => String(w.date_key) >= today)
      .sort((a, b) => String(a.date_key).localeCompare(String(b.date_key))).slice(0, 3);
    if (!list.length) { lWaste.append(el('div', 'wp-empty', T('waste.none'))); return; }
    list.forEach((w) => {
      const row = el('div', 'wp-ws');
      const sq = el('span', 'wp-ws-sq'); sq.style.background = w.type_color || FAMILY_COLOR; sq.setAttribute('aria-hidden', 'true');
      const key = String(w.date_key);
      const soon = key === today || key === addDays(today, 1);
      const box = el('div'); box.append(el('div', 'wp-ws-type', w.type_name), el('div', soon ? 'wp-ws-when wp-ws-when--soon' : 'wp-ws-when', relDay(key)));
      row.append(sq, box);
      lWaste.append(row);
    });
  }

  function drawAll() { applySettings(); drawClock(); drawTile(); drawWeather(); drawEvents(); drawTasks(); drawShop(); drawBirthdays(); drawWaste(); }

  /* ---------- Loading ---------- */
  async function loadShopping() {
    try {
      const wanted = cfg.shopList;
      if (!state.shopList || (wanted && state.shopList.id !== wanted && state.shopLists.some((l) => l.id === wanted))) {
        const lists = listOf(await api.get('/shopping', { signal }));
        state.shopLists = lists;
        state.shopList = lists.find((l) => l.id === wanted) || lists.find((l) => l.accepts_new_items !== 0) || lists[0] || null;
      }
      state.shopItems = state.shopList ? listOf(await api.get(`/shopping/${state.shopList.id}/items`, { signal })) : [];
      delete state.errors.shopping;
    } catch (err) { if (!signal?.aborted) { state.shopList = null; state.errors.shopping = errorText(err); noteFail(err); } }
  }
  // Only real connection errors count as "no connection", not a missing permission
  const noteFail = (err) => { if (!(err?.status >= 400 && err.status < 500)) state.netFail = true; };
  async function load() {
    if (signal?.aborted) return;
    if (state.loading) { state.reload = true; return; }
    state.loading = true;
    state.reload = false;
    state.netFail = false;
    const today = dayKey(new Date());
    const take = async (key, fn) => {
      try { await fn(); delete state.errors[key]; } catch (err) { if (!signal?.aborted) { state.errors[key] = errorText(err); noteFail(err); } }
    };
    if (Date.now() - store.at > SETTINGS_REFRESH_MS) await fetchSettings(); // first, so that only what is shown gets loaded
    if (signal?.aborted) return;
    await Promise.all([
      take('dashboard', async () => {
        const d = await api.get('/dashboard?audience=household', { signal });
        const data = d?.data && !Array.isArray(d.data) ? d.data : d;
        state.users = Array.isArray(data?.users) ? data.users : [];
      }),
      // Not from the dashboard: it only knows waste of today and tomorrow and no birthday of yesterday
      cfg.waste && take('waste', async () => { state.waste = listOf(await api.get(`/waste/occurrences?from=${today}&to=${addDays(today, WASTE_DAYS)}`, { signal })); }),
      cfg.birthdays && take('birthdays', async () => {
        if (state.birthdaysAt && Date.now() - state.birthdaysAt < BDAY_REFRESH_MS) return;
        state.birthdays = listOf(await api.get('/birthdays', { signal })).map((b) => ({ name: b.name, birth_date: b.birth_date, year_unknown: b.year_unknown }));
        state.birthdaysAt = Date.now();
      }),
      take('calendar', async () => {
        const c = await api.get(`/calendar?from=${today}&to=${addDays(today, 1)}`, { signal });
        state.events = listOf(c).filter((e) => !e.birthday_name && !e.birthday_event_kind);
      }),
      take('tasks', async () => { state.tasks = listOf(await api.get('/tasks', { signal })); }),
      cfg.weather && take('weather', async () => { const w = await api.get('/weather', { signal }); state.weather = w?.data?.current ? w.data : null; } /* no place set in Yuvomi: show nothing */),
      cfg.shop && loadShopping(),
    ]);
    state.loading = false;
    if (signal?.aborted) return;
    if (state.reload) { load(); return; }
    // After loading: only what is still waiting or being saved stays hidden
    state.hidden = new Set([...(state.pending ? [state.pending.key] : []), ...state.inflight]);
    state.ready = true;
    if (!state.netFail) state.lastOk = Date.now();
    drawAll();
  }

  /* ---------- Ticking off with undo ---------- */
  function startPending(p) {
    if (state.pending) commitPending();
    state.hidden.add(p.key);
    p.left = UNDO_SECONDS;
    p.tick = every(() => {
      p.left -= 1;
      if (p.left <= 0) commitPending(); else drawToast();
    }, 1000);
    state.pending = p;
    closeModal();
    drawTasks(); drawShop(); drawTile(); drawToast();
  }
  function commitPending(opts) {
    const p = state.pending;
    if (!p) return Promise.resolve();
    stop(p.tick);
    state.pending = null;
    state.inflight.add(p.key);
    drawToast();
    return p.commit(opts).then(() => {
      state.inflight.delete(p.key);
      if (!opts?.keepalive && !p.local) load();
    }).catch((err) => {
      state.inflight.delete(p.key);
      state.hidden.delete(p.key);
      if (!signal?.aborted) { message(T('notSaved', { error: errorText(err) })); drawTasks(); drawShop(); drawTile(); }
    });
  }
  function undoPending() {
    const p = state.pending;
    if (!p) return;
    stop(p.tick);
    state.pending = null;
    state.hidden.delete(p.key);
    if (p.undo) p.undo();
    drawToast(); drawTasks(); drawShop(); drawTile();
  }
  let toastEl = null; let toastFor = null; let toastCount = null;
  function drawToast() {
    const p = state.pending;
    root.classList.toggle('has-toast', !!p);
    if (!toastEl || toastFor !== p) {
      if (toastEl) toastEl.remove();
      toastEl = null; toastFor = p;
      if (!p) return;
      toastEl = el('div', 'wp-toast');
      toastCount = el('span', 'wp-toast-count'); toastCount.setAttribute('aria-hidden', 'true');
      const text = el('span', 'wp-toast-text', p.text); text.setAttribute('role', 'status');
      const btn = el('button', 'wp-toast-btn', T('undo')); btn.type = 'button';
      btn.addEventListener('click', undoPending, { signal });
      toastEl.append(toastCount, text, btn);
      layer.append(toastEl);
      markOverflow(lTasks);
    }
    toastCount.textContent = p.left; // only the number and the ring change, the button stays the same element
    toastCount.style.setProperty('--wp-left', p.left / UNDO_SECONDS);
  }
  let msgEl = null;
  function message(text, ok = false) {
    if (msgEl) msgEl.remove();
    msgEl = el('div', ok ? 'wp-msg wp-msg--ok' : 'wp-msg', text); msgEl.setAttribute('role', ok ? 'status' : 'alert');
    layer.append(msgEl);
    const mine = msgEl;
    later(() => { if (msgEl === mine) { msgEl.remove(); msgEl = null; } }, 6000);
  }

  /* ---------- Dialogs ---------- */
  let modalEl = null;
  let returnFocus = null;
  let modalKey = null; // keys for the PIN pad
  let modalIdle = null;  // forgotten dialog: closes after 10 minutes without a touch
  const wakeModal = () => { if (modalIdle) stop(modalIdle); modalIdle = modalEl ? later(() => { modalIdle = null; closeModal(); }, DIALOG_IDLE_MS) : null; };
  ['pointerdown', 'keydown', 'input'].forEach((n) => root.addEventListener(n, () => { if (modalEl) wakeModal(); }, { signal, passive: true, capture: true }));
  let modalGuard = null; // form: state when opened, so that input in progress is not lost
  function closeModal() {
    if (modalEl) { modalEl.remove(); modalEl = null; if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true }); }
    returnFocus = null; state.modal = null; modalGuard = null; modalKey = null;
    if (modalIdle) { stop(modalIdle); modalIdle = null; }
    leaveTyping();
  }
  // Tap beside the dialog or Esc: closes only while nothing has been entered
  function dismissModal() {
    if (modalGuard && modalGuard.now() !== modalGuard.start) { modalGuard.hint(); return; }
    closeModal();
  }
  root.addEventListener('keydown', (e) => {
    if (!modalEl) { if (state.view && e.key === 'Escape') { e.preventDefault(); closeView(); } return; }
    if (e.key === 'Escape') { e.preventDefault(); dismissModal(); return; }
    if (modalKey?.(e.key)) { e.preventDefault(); return; }
    if (e.key !== 'Tab') return; // focus stays inside the dialog
    const f = [...modalEl.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !modalEl.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !modalEl.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }, { signal });
  function dialog(title) {
    closeModal();
    returnFocus = document.activeElement;
    const overlay = el('div', 'wp-overlay');
    const dlg = el('div', 'wp-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true');
    const h = el('div', 'wp-dlg-head'); const h2 = el('h2', null, title); h2.id = 'wp-dlg-title';
    dlg.setAttribute('aria-labelledby', 'wp-dlg-title');
    const x = el('button', 'wp-x'); x.type = 'button'; x.setAttribute('aria-label', T('close')); x.append(icon('x'));
    x.addEventListener('click', closeModal, { signal });
    h.append(h2, x);
    const body = el('div', 'wp-dlg-body');
    dlg.append(h, body);
    overlay.append(dlg);
    let downOutside = false; // pressing inside the dialog and releasing outside does not count
    overlay.addEventListener('pointerdown', (e) => { downOutside = e.target === overlay; }, { signal });
    overlay.addEventListener('click', (e) => { if (e.target === overlay && downOutside) dismissModal(); }, { signal });
    body.addEventListener('scroll', () => markOverflow(body), { signal, passive: true });
    if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { if (body.isConnected) markOverflow(body); else ro.disconnect(); }); ro.observe(body); }
    layer.append(overlay);
    if (msgEl) { msgEl.remove(); msgEl = null; } // an old message must not cover the dialog
    modalEl = overlay; wakeModal();
    return { dlg, body };
  }
  let fieldSeq = 0;
  function row(label, control, required) {
    const r = el('div', 'wp-row');
    const id = `wp-f${++fieldSeq}`;
    const l = el('label', 'wp-lbl', label); l.htmlFor = id;
    if (required) { const s = el('span', 'wp-req', ' *'); l.append(s); }
    control.id = id;
    r.append(l, control);
    return r;
  }
  const full = (r) => { r.classList.add('wp-row--full'); return r; }; // forms in two columns: this row takes both
  function input(type, value) { const i = el('input', 'wp-fld'); i.type = type; if (value) i.value = value; return i; }
  function select(options, value) {
    const s = el('select', 'wp-fld');
    options.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; s.append(o); });
    s.value = value; return s;
  }
  function switchRow(label, initial) {
    const r = el('div', 'wp-row');
    const id = `wp-f${++fieldSeq}`;
    const l = el('span', 'wp-lbl', label); l.id = id;
    const sw = el('button', 'wp-switch'); sw.type = 'button'; sw.setAttribute('aria-labelledby', id);
    sw.setAttribute('aria-pressed', String(!!initial));
    sw.addEventListener('click', () => { sw.setAttribute('aria-pressed', String(sw.getAttribute('aria-pressed') !== 'true')); sw.dispatchEvent(new Event('change')); }, { signal });
    r.append(l, sw);
    return { row: r, sw, get on() { return sw.getAttribute('aria-pressed') === 'true'; } };
  }
  function peopleChips(label) {
    const r = el('div', 'wp-row wp-row--stack');
    r.append(el('span', 'wp-lbl', label));
    const chips = el('div', 'wp-chips');
    const selected = new Set();
    people().forEach((u) => {
      const c = el('button', 'wp-chip', u.display_name); c.type = 'button';
      const color = userColor(u);
      const paint = () => {
        const on = selected.has(u.id);
        c.setAttribute('aria-pressed', String(on));
        c.style.borderColor = color; c.style.background = on ? color : 'transparent'; c.style.color = on ? inkOn(color) : '';
      };
      c.addEventListener('click', () => { if (selected.has(u.id)) selected.delete(u.id); else selected.add(u.id); paint(); }, { signal });
      paint(); chips.append(c);
    });
    if (!people().length) chips.append(el('span', 'wp-empty', T('people.none')));
    r.append(chips);
    return { row: r, ids: () => [...selected] };
  }
  function footer(dlg, onSubmit, okText = T('create')) {
    const f = el('div', 'wp-dlg-foot');
    const msg = el('span', 'wp-dlg-msg'); msg.setAttribute('role', 'alert');
    const say = (t, hint = false) => { msg.textContent = t; msg.classList.toggle('is-hint', hint); };
    dlg.addEventListener('input', (e) => { e.target.removeAttribute?.('aria-invalid'); say(''); }, { signal }); // corrected: remove the message
    const cancel = el('button', 'wp-btn-sec', T('cancel')); cancel.type = 'button';
    cancel.addEventListener('click', closeModal, { signal });
    const ok = el('button', 'wp-btn-pri', okText); ok.type = 'button';
    ok.addEventListener('click', async () => {
      say(''); ok.disabled = true;
      dlg.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
      // Name the error and jump straight to the field
      try { await onSubmit((t, field) => { say(t); field?.setAttribute('aria-invalid', 'true'); field?.focus(); }); } catch (err) { say(T('notSaved', { error: errorText(err) })); }
      if (modalEl) ok.disabled = false;
    }, { signal });
    f.append(msg, cancel, ok);
    dlg.append(f);
    const now = () => JSON.stringify([...dlg.querySelectorAll('.wp-dlg-body input, .wp-dlg-body select, .wp-dlg-body [aria-pressed]')].map((n) => n.getAttribute('aria-pressed') ?? n.value));
    modalGuard = { now, start: now(), hint: () => say(T('guard', { ok: okText, cancel: T('cancel') }), true) };
  }

  /* Event details (read only) – tapping an event in "today" or "tomorrow" */
  const longDate = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
  function whenText(e) {
    const s = String(e.start_datetime || ''); const en = String(e.end_datetime || s);
    const sd = s.slice(0, 10); const ed = en.slice(0, 10) || sd;
    if (isAllDay(e)) return sd === ed ? `${longDate(sd)} · ${T('allDay')}` : `${longDate(sd)} – ${longDate(ed)}`;
    const st = hm(s.slice(11, 16)); const et = hm(en.slice(11, 16)); const oc = (t) => (hour12() ? t : T('clock', { time: t }));
    if (sd !== ed) return `${longDate(sd)}, ${st} – ${longDate(ed)}, ${oc(et)}`;
    return et && et !== st ? `${longDate(sd)} · ${oc(`${st}–${et}`)}` : `${longDate(sd)} · ${oc(st)}`;
  }
  function repeatText(rule) {
    const m = /FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/.exec(String(rule || ''));
    if (!m) return '';
    const n = Number((/INTERVAL=(\d+)/.exec(rule) || [])[1] || 1);
    return n > 1 ? T(`every.${m[1]}`, { n }) : T(`rep.${m[1]}`);
  }
  function openEventDetail(e) {
    if (!e) return;
    const { dlg, body } = dialog(e.title || T('event.one'));
    dlg.classList.add('wp-dlg--detail');
    const info = (label, content) => {
      const r = el('div', 'wp-info');
      r.append(el('div', 'wp-info-lbl', label));
      const v = el('div', 'wp-info-val'); if (typeof content === 'string') v.textContent = content; else v.append(content);
      r.append(v); body.append(r);
    };
    info(T('f.when'), whenText(e));
    const rep = repeatText(e.recurrence_rule);
    if (rep) info(T('f.repeats'), rep);
    if (e.location) info(T('f.place'), e.location);
    const who = realAssignees(e.assigned_users);
    const w = el('div', 'wp-info-who'); w.append(avatars(who), el('span', null, namesOf(who)));
    info(T('f.who'), w);
    if (e.has_reminder) info(T('f.remind'), T('f.remindSet'));
    let note = null; let noteMore = null;
    if (e.description) {
      const box = el('div');
      note = el('div', 'wp-info-note', e.description);
      noteMore = el('div', 'wp-info-more'); noteMore.append(icon('chevron', 18), el('span', null, T('moreBelow')));
      box.append(note, noteMore); info(T('f.note'), box);
    }
    const f = el('div', 'wp-dlg-foot');
    const close = el('button', 'wp-btn-pri', T('close')); close.type = 'button';
    close.addEventListener('click', closeModal, { signal });
    f.append(close); dlg.append(f);
    if (note) {
      if (note.scrollHeight - note.clientHeight > 4) {
        note.tabIndex = 0; note.setAttribute('role', 'region'); note.setAttribute('aria-label', T('f.note'));
        const upd = () => { markOverflow(note); noteMore.style.visibility = note.classList.contains('is-clipped') ? 'visible' : 'hidden'; };
        note.addEventListener('scroll', upd, { signal, passive: true }); upd();
      } else noteMore.remove();
    }
    close.focus();
  }
  const remindOptions = () => REMIND_CHOICES.map((k) => [k, T(`remind.${k}`)]);
  function openEvent() {
    const { dlg, body } = dialog(T('event.new'));
    dlg.classList.add('wp-dlg--form');
    const today = dayKey(new Date());
    const title = input('text');
    const allDay = switchRow(T('f.allDay'), false);
    const date = input('date', today);
    const timesRow = el('div', 'wp-row');
    const from = input('time', '10:00'); from.classList.add('wp-fld--time'); from.id = `wp-f${++fieldSeq}`;
    const to = input('time', '11:00'); to.classList.add('wp-fld--time'); to.id = `wp-f${++fieldSeq}`;
    const lf = el('label', 'wp-sr', T('f.from')); lf.htmlFor = from.id;
    const lt = el('label', 'wp-sr', T('f.to')); lt.htmlFor = to.id;
    const times = el('div', 'wp-times'); times.append(lf, from, el('span', 'wp-ev-who', T('f.until')), lt, to);
    timesRow.append(el('span', 'wp-lbl', T('f.time')), times);
    from.addEventListener('change', () => {
      const [h, m] = from.value.split(':').map(Number);
      if (Number.isFinite(h)) to.value = `${pad(Math.min(h + 1, 23))}:${pad(m || 0)}`;
    }, { signal });
    allDay.sw.addEventListener('change', () => { timesRow.hidden = allDay.on; }, { signal });
    const who = peopleChips(T('f.who'));
    const place = input('text');
    const repeat = select(['none', 'daily', 'weekly', 'monthly', 'yearly'].map((k) => [k, T(`repeat.${k}`)]), 'none');
    const remind = select(remindOptions(), cfg.remind);
    body.append(full(row(T('f.title'), title, true)), allDay.row, row(T('f.date'), date, true), timesRow, row(T('f.placeOpt'), place),
      who.row, row(T('f.repeat'), repeat), row(T('f.remind'), remind));
    footer(dlg, async (fail) => {
      if (!title.value.trim()) return fail(T('need.title'), title);
      if (!date.value) return fail(T('need.date'), date);
      if (!allDay.on && to.value && from.value && to.value < from.value) return fail(T('need.order'), to);
      const ids = who.ids();
      const payload = {
        title: title.value.trim(),
        all_day: allDay.on,
        start_datetime: allDay.on ? date.value : `${date.value}T${from.value || '00:00'}`,
        end_datetime: allDay.on ? date.value : `${date.value}T${to.value || from.value || '00:00'}`,
        assigned_to: ids.length ? ids : null,
        location: place.value.trim() || null,
        recurrence_rule: repeat.value === 'none' ? null : `FREQ=${repeat.value.toUpperCase()};INTERVAL=1`,
        visibility: 'all',
      };
      const res = await api.post('/calendar', payload);
      const id = res?.data?.id ?? res?.id;
      closeModal();
      message(T('event.created', { title: payload.title, date: relDay(date.value) }), true);
      if (remind.value !== 'none' && id) {
        try {
          // Series: Yuvomi reminds of the first occurrence only
          const at = remindAt({ all_day: allDay.on, start_datetime: payload.start_datetime }, Number(remind.value));
          if (at.getTime() > Date.now()) await api.put(`/reminders?entity_type=event&entity_id=${id}`, { remind_ats: [at.toISOString()] });
        } catch (err) { message(T('event.remindFailed', { error: errorText(err) })); }
      }
      load();
    });
    title.focus();
  }

  function openTask() {
    const { dlg, body } = dialog(T('tasks.new'));
    dlg.classList.add('wp-dlg--form');
    const title = input('text');
    const who = peopleChips(T('f.assignee'));
    const due = input('date', dayKey(new Date()));
    const time = input('time');
    const prio = select(['none', 'low', 'medium', 'high', 'urgent'].map((k) => [k, T(`prio.${k}`)]), 'none');
    body.append(full(row(T('f.title'), title, true)), who.row, row(T('f.due'), due), row(T('f.timeOpt'), time), row(T('f.prio'), prio));
    footer(dlg, async (fail) => {
      if (!title.value.trim()) return fail(T('need.title'), title);
      const ids = who.ids();
      await api.post('/tasks', {
        title: title.value.trim(),
        assigned_to: ids.length ? ids : null,
        due_date: due.value || null,
        due_time: due.value && time.value ? time.value : null,
        priority: prio.value,
      });
      closeModal();
      message(due.value ? T('tasks.createdOn', { title: title.value.trim(), date: relDay(due.value) }) : T('tasks.created', { title: title.value.trim() }), true);
      load();
    });
    title.focus();
  }

  function openBday() {
    const { dlg, body } = dialog(T('bday.new'));
    dlg.classList.add('wp-dlg--form');
    const name = input('text');
    const date = input('date');
    const unknown = switchRow(T('f.yearUnknown'), false);
    const note = input('text');
    body.append(full(row(T('f.name'), name, true)), row(T('f.birth'), date, true), unknown.row, full(row(T('f.noteOpt'), note)));
    footer(dlg, async (fail) => {
      if (!name.value.trim()) return fail(T('need.name'), name);
      if (!date.value) return fail(T('need.birth'), date);
      await api.post('/birthdays', {
        name: name.value.trim(),
        birth_date: date.value,
        year_unknown: unknown.on,
        notes: note.value.trim() || null,
      });
      state.birthdaysAt = 0;
      closeModal();
      message(T('bday.created', { name: name.value.trim() }), true);
      load();
    });
    name.focus();
  }

  function openWho(t) {
    const { dlg, body } = dialog(T('who.title'));
    body.append(el('div', 'wp-who-q', T('who.question', { title: t.title })));
    const g = el('div', 'wp-who-grid');
    people().forEach((u) => {
      const b = el('button', 'wp-who'); b.type = 'button';
      const c = el('span', 'wp-who-circle'); fillFace(c, u); c.setAttribute('aria-hidden', 'true');
      b.append(c, el('span', 'wp-who-name', u.display_name));
      b.addEventListener('click', () => completeTask(t, u), { signal });
      g.append(b);
    });
    if (!people().length) g.append(el('span', 'wp-empty', T('people.none')));
    body.append(g);
    const f = el('div', 'wp-dlg-foot');
    const cancel = el('button', 'wp-btn-sec', T('cancel')); cancel.type = 'button';
    cancel.addEventListener('click', closeModal, { signal });
    f.append(cancel);
    dlg.append(f);
  }

  /* ---------- Settings: locked note in Yuvomi ----------
     Modules have no storage of their own on the server. The note holds the PIN in plain text at the top and one line with the values below.
     Every account has its own note, so every tablet has its own settings. Until an account has saved for the first time, the oldest note counts
     (before 0.9.0 there was only one for all); saving then makes an own one from it and leaves the old one alone.
     status: 'ok' read, 'none' no note yet, 'denied' no permission, 'error' not reachable */
  const store = { id: null, title: '', status: 'error', pin: '', at: 0, queue: Promise.resolve(), known: !!readLocal(SETTINGS_CACHE) }; // known: the settings were read at least once on this device
  function useSettings(next) {
    const relit = dimmed && (next.nightLevel !== cfg.nightLevel);
    cfg = next;
    if (relit) setDim(false);
    writeLocal(SETTINGS_CACHE, cfg);
  }
  async function fetchSettings() {
    let timer = null;
    const tooLong = new Promise((_, fail) => { timer = later(() => fail(new Error('timeout')), SETTINGS_WAIT_MS); });
    try {
      const found = listOf(await Promise.race([api.get('/notes', { signal }), tooLong])).filter((n) => SETTINGS_RE.test(String(n.content || ''))).sort((a, b) => a.id - b.id);
      const own = found.find((n) => myId && Number(n.created_by) === myId);
      const note = own || found[0];
      store.at = Date.now(); store.known = true; store.title = note?.title || '';
      if (!note) { store.id = null; store.pin = ''; store.status = 'none'; useSettings(cleanSettings(null)); return; }
      store.id = own ? own.id : null; store.status = 'ok';
      store.pin = (PIN_RE.exec(note.content) || [])[1] || '';
      let raw = null;
      try { raw = JSON.parse(SETTINGS_RE.exec(note.content)[1]); } catch { /* damaged by hand: defaults */ }
      useSettings(cleanSettings(raw));
    } catch (err) {
      store.status = err?.status === 403 ? 'denied' : 'error';
      if (store.status === 'denied') store.at = Date.now(); // do not ask again every minute
    } finally { stop(timer); }
  }
  const noteText = (pin, data) => `PIN: ${pin}\n\n${T('note.text')}\n\n\`\`\`\nwall-planner:1 ${JSON.stringify(data)}\n\`\`\``;
  // With the name of the account, so that an administrator finds the right note
  const ownTitle = () => { const name = String(context?.user?.display_name || state.users.find((u) => u.id === myId)?.display_name || '').trim(); return name ? `${T('note.title')} (${name})` : T('note.title'); };
  const noteTitle = () => store.title || ownTitle();
  // Always writes on top of the freshly read state, so that two devices with the same account do not overwrite each other
  function saveSettings(change, pin) {
    const run = async () => {
      await fetchSettings();
      if (store.status === 'denied' || store.status === 'error') throw new Error(T(`set.${store.status}`));
      const code = pin || store.pin;
      if (!PIN_SIZES.includes(code.length)) throw new Error(T('set.noNote'));
      const next = cleanSettings({ ...cfg, ...change(cfg) });
      try {
        if (store.id) {
          const title = !store.title || store.title === T('note.title') ? ownTitle() : store.title; // a title changed by hand stays
          await api.put(`/notes/${store.id}`, { title, content: noteText(code, next), locked: true });
          store.title = title;
        } else {
          const title = ownTitle();
          const res = await api.post('/notes', { title, content: noteText(code, next), visibility: 'all', locked: true });
          store.id = res?.data?.id ?? res?.id ?? null; store.title = title;
        }
      } catch (err) { if (err?.status === 403) throw new Error(T('set.denied')); throw err; }
      store.pin = code; store.status = 'ok'; store.at = Date.now(); shopFreeUntil = 0;
      useSettings(next);
    };
    const p = store.queue.then(run);
    store.queue = p.catch(() => {});
    return p;
  }

  function remindAt(e, minutes) {
    const s = String(e.start_datetime);
    const base = new Date(e.all_day ? `${s.slice(0, 10)}T${pad(ALLDAY_REMIND_HOUR)}:00` : s.slice(0, 16));
    return new Date(base.getTime() - minutes * 60_000);
  }
  /* ---------- PIN and settings ---------- */
  const pinGuard = { tries: 0, until: 0 };
  // `size` digits on our own pad, without the on-screen keyboard
  function pinDialog(title, hint, size, onPin) {
    const { dlg, body } = dialog(title);
    dlg.classList.add('wp-dlg--pin');
    const text = el('div', 'wp-pin-hint', hint); text.setAttribute('role', 'status');
    const dots = el('div', 'wp-pin-dots'); dots.setAttribute('role', 'img');
    const pads = el('div', 'wp-pin-pad');
    let code = ''; let busy = false;
    const draw = () => {
      dots.replaceChildren(...Array.from({ length: size }, (_, i) => el('span', i < code.length ? 'wp-pin-dot is-on' : 'wp-pin-dot')));
      dots.setAttribute('aria-label', T('pin.progress', { n: code.length, total: size }));
    };
    const say = (t, bad) => { text.textContent = t; text.classList.toggle('is-bad', !!bad); };
    const press = async (k) => {
      if (busy) return;
      if (k === 'del') { code = code.slice(0, -1); draw(); return; }
      if (code.length < size) code += k;
      draw();
      if (code.length < size) return;
      busy = true;
      const full = code;
      await new Promise((done) => { later(done, 160); }); // let the last dot be visible for a moment
      if (dlg.isConnected) await onPin(full, say);
      code = ''; busy = false; if (dlg.isConnected) draw();
    };
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].forEach((k) => {
      if (!k) { pads.append(el('span')); return; }
      const b = el('button', 'wp-pin-key', k === 'del' ? null : k); b.type = 'button';
      if (k === 'del') { b.append(icon('del', 28)); b.setAttribute('aria-label', T('pin.del')); }
      b.addEventListener('click', () => press(k), { signal }); pads.append(b);
    });
    modalKey = (key) => { if (/^\d$/.test(key)) { press(key); return true; } if (key === 'Backspace') { press('del'); return true; } return false; };
    body.append(text, dots, pads); draw();
    pads.querySelector('button').focus({ preventScroll: true });
    return { dlg, body, resize: (n) => { size = n; } }; // counts from the next attempt on
  }
  // New PIN: enter it twice
  function newPin(title, hint, size, onSaved) {
    let first = '';
    pinDialog(title, hint, size, async (code, say) => {
      if (!first) { first = code; say(T('pin.repeat')); return; }
      if (first !== code) { first = ''; say(T('pin.mismatch'), true); return; }
      say(T('pin.saving'));
      try { await saveSettings(() => ({}), code); onSaved(); } catch (err) { first = ''; say(T('notSaved', { error: errorText(err) }), true); }
    });
  }
  // Reads the note afresh. false: a read is already running, or something else was opened in the meantime
  let pinBusy = false;
  async function readPin() {
    if (pinBusy) return false;
    pinBusy = true;
    await fetchSettings();
    pinBusy = false;
    if (signal?.aborted || modalEl || state.view) return false;
    drawAll();
    return true;
  }
  // Why the PIN cannot be checked right now, as a text key
  const pinProblem = () => (store.status === 'denied' ? 'pin.denied' : store.status === 'error' ? 'pin.error' : store.pin ? '' : 'pin.none');
  // The PIN is read again for every attempt, so a changed one counts at once. No answer from Yuvomi: stays locked
  function askPin(title, onOk) {
    const { dlg, body, resize } = pinDialog(title, T('pin.enter'), store.pin.length, async (code, say) => {
      const wait = Math.ceil((pinGuard.until - Date.now()) / 1000);
      if (wait > 0) { say(T('pin.wait', { n: wait }), true); return; }
      await fetchSettings();
      if (signal?.aborted || !dlg.isConnected) return;
      const problem = pinProblem();
      if (problem) { say(T(problem), true); return; }
      if (code === store.pin) { pinGuard.tries = 0; onOk(); return; }
      resize(store.pin.length); // it may have been changed to another length in the meantime
      pinGuard.tries += 1;
      if (pinGuard.tries >= PIN_TRIES) { pinGuard.tries = 0; pinGuard.until = Date.now() + PIN_PAUSE_MS; say(T('pin.wait', { n: PIN_PAUSE_MS / 1000 }), true); return; }
      say(T('pin.wrong'), true);
    });
    body.append(el('div', 'wp-pin-help', T('pin.forgot', { note: noteTitle() })));
  }
  // New entries: asks for the PIN if the settings say so, then runs action(true). Without PIN: action(false) at once
  async function withPin(key, title, action) {
    if (!cfg[key] && store.known) { action(false); return; }
    if (!await readPin()) return;
    // An account that may not read notes and never could has no settings, so nothing is protected
    if (!cfg[key] && (store.known || store.status === 'denied')) { action(false); return; }
    const problem = pinProblem();
    if (problem) { message(T(problem)); return; }
    askPin(title, () => action(true));
  }
  async function openGear() {
    if (!await readPin()) return;
    if (store.status === 'denied' || store.status === 'error') { message(T(`set.${store.status}`)); return; }
    if (!store.pin) { newPin(T('pin.newTitle'), T('pin.newHint'), PIN_SIZES[0], openSettings); return; }
    askPin(T('set.title'), openSettings);
  }
  function openSettings() {
    const { dlg, body } = dialog(T('set.title'));
    dlg.classList.add('wp-dlg--set');
    if (VERSION) dlg.querySelector('h2').after(el('span', 'wp-set-version', T('set.version', { version: VERSION })));
    // Enough width: sections on the left, the chosen one on the right. Otherwise everything below each other (CSS decides)
    const tabs = el('div', 'wp-set-nav'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-orientation', 'vertical'); tabs.setAttribute('aria-label', T('set.title'));
    const main = el('div', 'wp-set-main');
    body.append(tabs, main);
    let box = main; // the section being filled
    const parts = [];
    const show = (p) => { parts.forEach((o) => { const me = o === p; o.sec.classList.toggle('is-on', me); o.tab.setAttribute('aria-selected', String(me)); o.tab.tabIndex = me ? 0 : -1; }); main.scrollTop = 0; markMain(); };
    const markMain = () => { markOverflow(main); body.classList.toggle('is-clipped', main.classList.contains('is-clipped') || body.scrollHeight - body.clientHeight - body.scrollTop > 4); };
    main.addEventListener('scroll', markMain, { signal, passive: true });
    const part = (label, hint) => {
      const sec = el('section', 'wp-set-sec'); const id = `wp-set-${parts.length}`;
      const h = el('div', 'wp-set-h'); h.append(el('h3', null, label)); if (hint) h.append(el('p', null, hint)); sec.append(h); main.append(sec);
      const tab = el('button', 'wp-set-tab', label); tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.id = `${id}-tab`; tab.setAttribute('aria-controls', id);
      sec.id = id; sec.setAttribute('role', 'tabpanel'); sec.setAttribute('aria-labelledby', tab.id);
      const p = { sec, tab }; parts.push(p); tabs.append(tab); box = sec;
      tab.addEventListener('click', () => show(p), { signal });
    };
    tabs.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
      e.preventDefault();
      const next = parts[(parts.findIndex((p) => p.tab === e.target) + step + parts.length) % parts.length]; show(next); next.tab.focus();
    }, { signal });
    const toggle = (label, on) => { const w = switchRow(label, on); box.append(w.row); return w; };
    const pick = (label, options, value) => { const c = select(options, String(value)); box.append(row(label, c)); return c; };
    const days = (value) => [...new Set([1, 3, 7, 14, 30, value])].sort((a, b) => a - b).map((n) => [String(n), T('days', { count: n })]);
    const hours = Array.from({ length: 24 }, (_, h) => [String(h), clockText(h, 0)]);

    part(T('set.people'), T('set.peopleHint'));
    const persons = state.users.map((u) => {
      const w = toggle(u.id === myId ? T('set.thisAccount', { name: u.display_name }) : u.display_name, !cfg.hidden.includes(u.id));
      const lbl = w.row.querySelector('.wp-lbl'); lbl.classList.add('wp-set-person'); lbl.prepend(avatars([u]));
      return [u.id, w];
    });
    if (!persons.length) box.append(el('div', 'wp-set-empty', T('people.none')));

    part(T('set.tiles'), T('set.tilesHint'));
    const on = {};
    [['weather', 'set.weather'], ['shop', 'shop.title'], ['birthdays', 'bday.title'], ['waste', 'waste.title'], ['board', 'board.title'], ['mirror', 'mirror.title']]
      .forEach(([k, label]) => { on[k] = toggle(T(label), cfg[k]); });

    part(T('set.content'));
    const taskDays = pick(T('set.taskDays'), days(cfg.taskDays), cfg.taskDays);
    const birthdayDays = pick(T('set.birthdayDays'), days(cfg.birthdayDays), cfg.birthdayDays);
    const remind = pick(T('set.remind'), remindOptions(), cfg.remind);
    const lists = state.shopLists;
    const shopList = lists.length > 1 ? pick(T('set.shopList'), lists.map((l) => [String(l.id), l.name]), state.shopList?.id ?? lists[0].id) : null;

    part(T('set.night'), T(fully ? 'set.nightHint' : 'set.nightNoFully'));
    const night = toggle(T('set.nightOn'), cfg.night);
    const nightFrom = pick(T('set.nightFrom'), hours, cfg.nightFrom);
    const nightTo = pick(T('set.nightTo'), hours, cfg.nightTo);
    const level = el('input', 'wp-range'); level.type = 'range'; level.min = '0'; level.max = '100'; level.step = '1'; level.value = String(Math.min(100, cfg.nightLevel));
    const levelRow = row(T('set.nightLevel'), level); const levelOut = el('output', 'wp-range-out', level.value); levelRow.append(levelOut);
    level.addEventListener('input', () => { levelOut.textContent = level.value; }, { signal });
    box.append(levelRow);
    const nightRows = [nightFrom.closest('.wp-row'), nightTo.closest('.wp-row'), levelRow];
    const syncNight = () => { nightRows.forEach((n) => { n.hidden = !night.on; }); markMain(); };
    night.sw.addEventListener('change', syncNight, { signal }); syncNight();

    part(T('set.pin'), T('set.pinHint', { note: noteTitle() }));
    const locks = {};
    [['pinEvent', 'set.pinEvent'], ['pinTask', 'set.pinTask'], ['pinShop', 'set.pinShop'], ['pinBirthday', 'set.pinBirthday']]
      .forEach(([k, label]) => { locks[k] = toggle(T(label), cfg[k]); });
    const size = store.pin.length;
    const length = pick(T('set.pinLength'), PIN_SIZES.map((n) => [String(n), T('set.digits', { n })]), size);
    const change = el('button', 'wp-btn-sec wp-set-pin', T('pin.change')); change.type = 'button';
    const pinRow = el('div', 'wp-row'); pinRow.append(change); box.append(pinRow);

    show(parts[0]);

    footer(dlg, async () => {
      const shown = new Set(persons.map(([id]) => id));
      const hidden = persons.filter(([, w]) => !w.on).map(([id]) => id);
      await saveSettings((c) => ({
        hidden: [...c.hidden.filter((id) => !shown.has(id)), ...hidden], // accounts that are not loaded right now stay as they were
        weather: on.weather.on, shop: on.shop.on, birthdays: on.birthdays.on, waste: on.waste.on, board: on.board.on, mirror: on.mirror.on,
        taskDays: Number(taskDays.value), birthdayDays: Number(birthdayDays.value), remind: remind.value,
        shopList: shopList ? Number(shopList.value) : c.shopList,
        night: night.on, nightFrom: Number(nightFrom.value), nightTo: Number(nightTo.value), nightLevel: Number(level.value),
        pinEvent: locks.pinEvent.on, pinTask: locks.pinTask.on, pinShop: locks.pinShop.on, pinBirthday: locks.pinBirthday.on,
      }));
      closeModal(); message(T('set.saved'), true);
      if (!cfg.board && state.pending?.key === seenKey()) commitPending();
      state.birthdaysAt = 0;
      drawAll(); load();
    }, T('save'));
    const guard = modalGuard;
    const renew = (n) => {
      if (guard.now() !== guard.start) { guard.hint(); return; } // save first, otherwise the changes would be lost
      newPin(T('pin.change'), T('pin.newAgain', { n }), n, () => { closeModal(); message(T('pin.changed'), true); });
    };
    change.addEventListener('click', () => renew(size), { signal });
    // Another length needs another PIN: asks for it at once. The choice itself goes back, it only counts once the new PIN is saved
    length.addEventListener('change', () => { const n = Number(length.value); length.value = String(size); renew(n); }, { signal });
    dlg.querySelector('.wp-x').focus({ preventScroll: true });
  }

  /* ---------- On-screen keyboard ----------
     Depending on the browser the keyboard covers the page (only visualViewport shrinks) or makes the window smaller.
     In both cases: the planner keeps its height, dialog and undo bar move into the visible part, the active field scrolls into view. */
  const vv = window.visualViewport || null;
  const hasTouch = navigator.maxTouchPoints > 0;
  const TEXT_TYPES = ['text', 'search', 'number', 'tel', 'email', 'url'];
  function textField() {
    const a = document.activeElement;
    return a && root.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && TEXT_TYPES.includes(a.type))) ? a : null;
  }
  function endTyping() {
    typing.on = false; typing.shift = 0;
    root.style.height = ''; root.classList.remove('is-kb', 'is-kb-low');
    ['--wp-kb-top', '--wp-kb-bottom'].forEach((n) => root.style.removeProperty(n));
    head.style.transform = ''; grid.style.transform = '';
    fitSize();
  }
  function leaveTyping() { if (typing.on) later(() => { if (typing.on && !textField()) endTyping(); }, KB_LEAVE_MS); }
  function fitKeyboard() {
    if (!typing.on || (vv && vv.scale > 1.05)) return; // pinch zoom is not a keyboard
    if (window.innerWidth !== typing.width) { endTyping(); startTyping(); return; } // device rotated, window changed
    const r = root.getBoundingClientRect();
    const top = vv ? vv.offsetTop : 0;
    const bottom = top + (vv ? vv.height : window.innerHeight);
    const covered = Math.max(0, r.bottom - bottom);
    const open = covered > KB_MIN;
    root.classList.toggle('is-kb', open);
    root.classList.toggle('is-kb-low', open && (bottom - Math.max(top, r.top)) / layout.unit < KB_LOW);
    root.style.setProperty('--wp-kb-top', `${open ? Math.max(0, top - r.top) : 0}px`);
    root.style.setProperty('--wp-kb-bottom', `${open ? covered : 0}px`);
    reveal(textField(), open ? bottom : r.bottom, open ? Math.max(top, 0) : null);
  }
  function reveal(field, visibleBottom, visibleTop = null) {
    if (!field) return;
    const box = field.closest('.wp-dlg-body');
    if (box) {
      const f = (field.closest('.wp-row') || field).getBoundingClientRect(); const b = box.getBoundingClientRect();
      if (f.bottom > b.bottom) box.scrollTop += f.bottom - b.bottom;
      else if (f.top < b.top) box.scrollTop -= b.top - f.top;
      markOverflow(box);
      return;
    }
    // Field outside a dialog (shopping): the planner moves up only if the field would really be covered
    const f = field.getBoundingClientRect();
    let need = Math.max(0, Math.round(f.bottom + typing.shift + 16 - visibleBottom));
    const withHints = field === shopInput && !shopHints.hidden;
    // Suggestions need room too: up to the point where the field is at the top of the visible part
    if (withHints && visibleTop !== null) need = Math.max(need, Math.min(need + shopHints.scrollHeight, Math.round(f.top + typing.shift - visibleTop - 8)));
    typing.shift = need;
    head.style.transform = need ? `translateY(-${need}px)` : ''; grid.style.transform = head.style.transform;
    if (withHints) fitHints(visibleBottom);
  }
  function startTyping() {
    if (!hasTouch || typing.on || !textField()) return;
    typing.on = true; typing.width = window.innerWidth;
    root.style.height = `${root.offsetHeight}px`; // the background stays put even if the window shrinks
    fitKeyboard();
  }
  root.addEventListener('focusin', (e) => {
    startTyping(); fitKeyboard();
    if (!textField() && e.target.closest?.('.wp-dlg-body .wp-row')) reveal(e.target, 0); // date, time, select
  }, { signal });
  root.addEventListener('focusout', leaveTyping, { signal });
  vv?.addEventListener('resize', fitKeyboard, { signal });
  vv?.addEventListener('scroll', fitKeyboard, { signal });
  window.addEventListener('resize', fitKeyboard, { signal });

  /* ---------- Board and mirror (full-screen views) ---------- */
  let viewEl = null;
  let viewOff = null; // cleans up the open view (timers, camera, saving)
  let viewBack = null;
  function openView(name, cls, label, back) {
    closeModal();
    closeView();
    state.view = name; viewBack = back;
    viewEl = el('section', `wp-view ${cls}`);
    viewEl.setAttribute('role', 'dialog'); viewEl.setAttribute('aria-modal', 'true'); viewEl.setAttribute('aria-label', label);
    head.inert = true; grid.inert = true;
    root.append(viewEl);
    return viewEl;
  }
  function closeView() {
    if (!viewEl) return;
    const off = viewOff; viewOff = null;
    if (off) off();
    viewEl.remove(); viewEl = null; state.view = null;
    head.inert = false; grid.inert = false;
    if (viewBack?.isConnected) viewBack.focus({ preventScroll: true });
    viewBack = null;
  }

  /* Board: strokes as coordinates at a width of 1280, each { c: colour, w: width, p: [x, y, …] } in tenths; the eraser paints white */
  // fresh: time of the last new stroke nobody has "seen" yet (0 = nothing new); before: state when the board was opened
  const board = { w: BOARD_BASE, h: 800, strokes: [], fresh: 0, before: 0, last: 0, saveError: false };
  function readBoard() {
    board.strokes = []; board.w = BOARD_BASE; board.h = 800; board.fresh = 0;
    try {
      const d = JSON.parse(window.localStorage.getItem(BOARD_KEY) || 'null');
      if (!d || !Array.isArray(d.strokes)) return;
      board.w = Number(d.w) > 0 ? Number(d.w) : BOARD_BASE; board.h = Number(d.h) > 0 ? Number(d.h) : 800;
      board.strokes = d.strokes.filter((t) => t && /^#[0-9a-f]{6}$/i.test(t.c) && Number(t.w) > 0 && Array.isArray(t.p) && t.p.length >= 2 && t.p.every(Number.isFinite));
      if (board.strokes.length && Number(d.fresh) > 0) board.fresh = Number(d.fresh);
    } catch { /* storage blocked or damaged: empty board */ }
  }
  function saveBoard() {
    try {
      if (board.strokes.length) window.localStorage.setItem(BOARD_KEY, JSON.stringify({ w: board.w, h: board.h, strokes: board.strokes, fresh: board.fresh }));
      else window.localStorage.removeItem(BOARD_KEY);
      board.saveError = false;
    } catch {
      if (!board.saveError) message(T('board.notSaved'));
      board.saveError = true;
    }
  }
  // Draws a stroke from point "from" on; smooth through the midpoints.
  // While drawing without the last half segment (tail = false), otherwise small spikes stick out at corners
  function paintStroke(g, t, from = 0, minWidth = 0, tail = true) {
    const p = t.p; const n = p.length / 2;
    const X = (i) => p[2 * i] / 10; const Y = (i) => p[2 * i + 1] / 10;
    g.strokeStyle = t.c; g.fillStyle = t.c; g.lineCap = 'round'; g.lineJoin = 'round';
    g.lineWidth = Math.max(t.w, minWidth);
    if (n === 1) { g.beginPath(); g.arc(X(0), Y(0), g.lineWidth / 2, 0, Math.PI * 2); g.fill(); return; }
    const mid = (i) => [(X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2];
    g.beginPath();
    let i = Math.max(0, from - 2);
    if (i === 0) { g.moveTo(X(0), Y(0)); g.lineTo(...mid(0)); } else g.moveTo(...mid(i));
    for (i += 1; i < n - 1; i += 1) g.quadraticCurveTo(X(i), Y(i), ...mid(i));
    if (tail) g.lineTo(X(n - 1), Y(n - 1));
    g.stroke();
  }
  function paintBoard(cv, scale, minWidth, dx = 0, dy = 0) {
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = BOARD_BG; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(scale, 0, 0, scale, dx, dy);
    board.strokes.forEach((t) => paintStroke(g, t, 0, minWidth));
    return g;
  }
  // Header button: a pen, or a tiny preview if there is something on the board
  function drawBoardPreview() {
    navBoard.pic.replaceChildren();
    let ink = false;
    if (board.strokes.length) {
      const cv = el('canvas', 'wp-nav-mini'); cv.width = 96; cv.height = 60; cv.setAttribute('aria-hidden', 'true');
      const scale = Math.min(cv.width / board.w, cv.height / board.h);
      const g = paintBoard(cv, scale, 1.6 / scale);
      const px = g.getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 0; i < px.length && !ink; i += 4) ink = px[i] < 236 || px[i + 1] < 236 || px[i + 2] < 236;
      if (ink) navBoard.pic.append(cv);
    }
    if (!ink) navBoard.pic.append(icon('pen'));
    navBoard.b.setAttribute('aria-label', ink ? T('board.hasInk') : T('board.title'));
    if (!ink) board.fresh = 0;
    drawTile();
    return ink;
  }
  /* Tile above "tasks": new drawing until somebody taps "Seen" */
  const seenKey = () => `seen:${board.fresh}`;
  function agoText(ms) {
    const min = Math.floor((Date.now() - ms) / 60_000);
    if (min < 1) return T('ago.now');
    if (min < 60) return T('ago.min', { n: min });
    const d = new Date(ms); const key = dayKey(d); const t = clockText(d.getHours(), d.getMinutes());
    return key === dayKey(new Date()) ? T('ago.at', { time: t }) : `${relDay(key)} ${t}`;
  }
  function drawTile() {
    const show = cfg.board && board.fresh > 0 && board.strokes.length > 0 && !state.hidden.has(seenKey());
    if (show) shotWhen.textContent = agoText(board.fresh);
    if (cShot.hidden === show) cShot.hidden = !show;
    if (show) drawShot();
  }
  let shotDone = '';
  function drawShot() {
    if (cShot.hidden) { shotDone = ''; return; }
    const w = shotBtn.clientWidth; const h = shotBtn.clientHeight;
    const key = `${board.fresh}/${board.strokes.length}/${w}x${h}`;
    if (!w || !h || key === shotDone) return;
    shotDone = key;
    // Where is something drawn? Paint it small and look for non-white pixels – this way the eraser counts correctly
    const probe = el('canvas'); probe.width = 320; probe.height = Math.max(1, Math.round(320 * board.h / board.w));
    const k = probe.width / board.w;
    const px = paintBoard(probe, k, 1.5 / k).getImageData(0, 0, probe.width, probe.height).data;
    let x0 = Infinity; let y0 = Infinity; let x1 = -1; let y1 = -1;
    for (let y = 0; y < probe.height; y += 1) {
      for (let x = 0; x < probe.width; x += 1) {
        const i = (y * probe.width + x) * 4;
        if (px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    shotCv.width = Math.round(w * dpr); shotCv.height = Math.round(h * dpr);
    const m = 12 * dpr; // margin; never larger than on the board itself
    const scale = Math.min((shotCv.width - 2 * m) * k / (x1 - x0 + 1), (shotCv.height - 2 * m) * k / (y1 - y0 + 1), dpr);
    paintBoard(shotCv, scale, 2 * dpr / scale, shotCv.width / 2 - (x0 + x1 + 1) / 2 / k * scale, shotCv.height / 2 - (y0 + y1 + 1) / 2 / k * scale);
  }
  function markSeen() {
    const seen = board.fresh;
    if (!seen) return;
    startPending({
      key: seenKey(), text: T('board.seenDone'), local: true,
      commit: () => {
        if (board.before === seen) board.before = 0;
        if (board.fresh === seen) board.fresh = 0; // drawn again in the meantime: stays "new"
        saveBoard(); drawTile();
        return Promise.resolve();
      },
    });
  }
  function openBoard() {
    const v = openView('board', 'wp-board', T('board.title'), navBoard.b);
    const bar = el('div', 'wp-board-bar');
    const cv = el('canvas', 'wp-board-cv'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', T('board.canvas'));
    v.append(bar, cv);
    const tool = { color: BOARD_INK, width: BOARD_WIDTHS[1][1], erase: false };
    const added = new WeakSet(); // new strokes since opening (without the eraser)
    board.before = board.fresh;
    const live = new Map(); // fingers drawing at the same time: pointerId → stroke
    let g = null; let scale = 1; let idle = null;

    const group = (label) => { const n = el('div', 'wp-board-grp'); n.setAttribute('role', 'group'); n.setAttribute('aria-label', label); bar.append(n); return n; };
    const toolBtn = (parent, label, cls, onClick) => {
      const b = el('button', `wp-board-btn ${cls || ''}`.trim()); b.type = 'button'; b.setAttribute('aria-label', label);
      b.addEventListener('click', () => { onClick(); sync(); }, { signal }); parent.append(b); return b;
    };
    const pens = group(T('board.pens')); pens.classList.add('wp-board-pens');
    const penBtns = [[T('board.black'), BOARD_INK, ''], ...people().map((u) => [u.display_name, userColor(u), initialsOf(u.display_name)])].map(([name, color, letter]) => {
      const b = toolBtn(pens, T('board.pen', { name }), 'wp-pen', () => { tool.color = color; tool.erase = false; });
      const dot = el('span', 'wp-pen-dot', letter); dot.style.background = color; dot.style.color = inkOn(color); b.append(dot);
      return [b, color];
    });
    const widths = group(T('board.widths'));
    const widthBtns = BOARD_WIDTHS.map(([name, w]) => {
      const b = toolBtn(widths, T(`board.${name}`), 'wp-width', () => { tool.width = w; tool.erase = false; });
      const dot = el('span', 'wp-width-dot'); dot.style.width = units(w + 4); dot.style.height = units(w + 4); b.append(dot);
      return [b, w];
    });
    const edit = group(T('board.edit'));
    const eraser = toolBtn(edit, T('board.eraser'), '', () => { tool.erase = !tool.erase; }); eraser.append(icon('eraser'));
    const undo = toolBtn(edit, T('board.back'), '', () => { board.strokes.pop(); redraw(); persist(); }); undo.append(icon('back'));
    const clear = el('button', 'wp-board-txt', T('board.clear')); clear.type = 'button';
    clear.addEventListener('click', clearBoard, { signal }); edit.append(clear);
    const close = el('button', 'wp-btn-pri wp-board-close', T('close')); close.type = 'button';
    close.addEventListener('click', closeView, { signal }); bar.append(close);

    function sync() {
      penBtns.forEach(([b, c]) => b.setAttribute('aria-pressed', String(!tool.erase && tool.color === c)));
      widthBtns.forEach(([b, w]) => b.setAttribute('aria-pressed', String(!tool.erase && tool.width === w)));
      eraser.setAttribute('aria-pressed', String(tool.erase));
      undo.disabled = !board.strokes.length; clear.disabled = !board.strokes.length;
    }
    function redraw() { if (cv.width) g = paintBoard(cv, scale); live.forEach((t) => paintStroke(g, t)); }
    function resize() {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!board.strokes.length && !live.size) { board.w = BOARD_BASE; board.h = Math.round(BOARD_BASE * r.height / r.width); }
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      scale = Math.min(cv.width / board.w, cv.height / board.h);
      redraw();
    }
    function clearBoard() {
      const old = board.strokes;
      if (!old.length) return;
      const oldFresh = board.fresh;
      // Storage is cleared only when the bar has run out; "undo" brings everything back, even if there are new strokes already
      startPending({
        key: 'board', text: T('board.cleared'), local: true,
        commit: () => { saveBoard(); drawBoardPreview(); return Promise.resolve(); },
        undo: () => { board.strokes = old.concat(board.strokes); board.before = Math.max(board.before, oldFresh); board.fresh = Math.max(board.fresh, oldFresh); if (state.view === 'board') { redraw(); sync(); } saveBoard(); drawBoardPreview(); },
      });
      board.strokes = []; board.fresh = 0; board.before = 0;
      redraw(); sync();
    }
    // While "undo" is running the old state stays stored
    // The board is "new" only while at least one new stroke remains
    const touch = () => { board.fresh = board.strokes.some((t) => added.has(t)) ? board.last : board.before; };
    const persist = () => { touch(); if (state.pending?.key !== 'board') saveBoard(); };
    const keep = (t) => { board.strokes.push(t); if (t.c !== BOARD_BG) { added.add(t); board.last = Date.now(); } };
    const wake = () => { if (idle) stop(idle); idle = later(() => { idle = null; if (live.size) wake(); else closeView(); }, BOARD_IDLE_MS); };

    const at = (e, r) => {
      const k = cv.width / r.width / scale * 10;
      return [Math.round((e.clientX - r.left) * k), Math.round((e.clientY - r.top) * k)];
    };
    cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault(); wake();
      try { cv.setPointerCapture(e.pointerId); } catch { /* finger already gone */ }
      const t = { c: tool.erase ? BOARD_BG : tool.color, w: tool.erase ? BOARD_ERASER : tool.width, p: at(e, cv.getBoundingClientRect()) };
      live.set(e.pointerId, t); paintStroke(g, t);
    }, { signal });
    cv.addEventListener('pointermove', (e) => {
      const t = live.get(e.pointerId);
      if (!t) return;
      const r = cv.getBoundingClientRect(); const from = t.p.length / 2;
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      (list.length ? list : [e]).forEach((ev) => {
        const [x, y] = at(ev, r); const n = t.p.length;
        if (Math.hypot(x - t.p[n - 2], y - t.p[n - 1]) >= 15) t.p.push(x, y); // nothing new below 1.5 px
      });
      if (t.p.length / 2 > from) paintStroke(g, t, from, 0, false);
    }, { signal });
    const finish = (e) => {
      const t = live.get(e.pointerId);
      if (!t) return;
      live.delete(e.pointerId); if (t.p.length > 2) paintStroke(g, t, t.p.length / 2); keep(t); persist(); sync(); wake();
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => cv.addEventListener(n, finish, { signal }));
    bar.addEventListener('pointerdown', wake, { signal });

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    ro?.observe(cv);
    viewOff = () => {
      ro?.disconnect(); if (idle) stop(idle);
      live.forEach(keep); live.clear(); touch();
      const ink = drawBoardPreview();
      if (state.pending?.key === 'board') return; // the undo bar saves it
      if (!ink) board.strokes = []; // everything erased = empty board
      saveBoard();
    };
    resize(); sync(); wake(); close.focus({ preventScroll: true });
  }

  /* Mirror: live picture of the front camera, mirrored; closes after 2 minutes, on leaving and when the page is hidden */
  function cameraError(err) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return T('cam.unsupported');
    if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') return T('cam.denied');
    if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return T('cam.none');
    if (err?.name === 'NotReadableError' || err?.name === 'AbortError') return T('cam.busy');
    return T('cam.failed', { error: errorText(err) });
  }
  function openMirror() {
    const v = openView('mirror', 'wp-mirror', T('mirror.title'), navMirror.b);
    const video = el('video', 'wp-mirror-video'); video.muted = true; video.autoplay = true; video.playsInline = true;
    video.setAttribute('aria-label', T('mirror.image'));
    const info = el('div', 'wp-mirror-info', T('cam.starting')); info.setAttribute('role', 'status');
    const foot = el('div', 'wp-mirror-foot');
    const rest = el('span', 'wp-mirror-rest'); rest.setAttribute('role', 'timer');
    const close = el('button', 'wp-btn-pri', T('close')); close.type = 'button';
    close.addEventListener('click', closeView, { signal });
    foot.append(rest, close); v.append(video, info, foot);
    let stream = null; let open = true;
    let until = Date.now() + MIRROR_SECONDS * 1000;
    const release = (st) => st?.getTracks().forEach((t) => t.stop());
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      rest.textContent = T('mirror.left', { time: `${Math.floor(left / 60)}:${pad(left % 60)}` });
      if (left <= 0) closeView();
    };
    const timer = every(tick, 500);
    viewOff = () => { open = false; stop(timer); release(stream); stream = null; video.srcObject = null; };
    tick(); close.focus({ preventScroll: true });
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('keine Kamera');
        const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!open) { release(st); return; } // closed in the meantime: switch the camera off at once
        stream = st; video.srcObject = st;
        st.getVideoTracks()[0]?.addEventListener('ended', () => { if (open) { info.textContent = T('cam.ended'); info.hidden = false; } });
        until = Date.now() + MIRROR_SECONDS * 1000; tick();
        info.hidden = true;
        await video.play();
      } catch (err) {
        if (!open || (stream && err?.name === 'AbortError')) return;
        info.textContent = cameraError(err); info.hidden = false; info.classList.add('is-error');
      }
    })();
  }

  /* ---------- Start and clean-up ---------- */
  readBoard();
  drawBoardPreview();
  drawAll();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) load(); else if (state.view === 'mirror') closeView();
  }, { signal });
  window.addEventListener('pagehide', () => { if (state.view) closeView(); }, { signal });
  signal?.addEventListener('abort', () => {
    endTyping();
    closeView(); // camera off, board saved
    if (state.pending) commitPending({ keepalive: true });
    timers.forEach((id) => { clearTimeout(id); clearInterval(id); });
    timers.clear();
  });
  await load();
  if (signal?.aborted) return;
  every(drawClock, 15_000);
  every(() => { if (!document.hidden) load(); }, REFRESH_MS);
}
