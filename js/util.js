// Utilidades: ids, fechas (claves locales YYYY-MM-DD) y formato es-AR.

export const uid = () =>
  globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

export const nowISO = () => new Date().toISOString();

// ---------- Fechas ----------
const pad = (n) => String(n).padStart(2, '0');

/** Clave de fecha local "YYYY-MM-DD". */
export function toDateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const today = () => toDateKey(new Date());

function keyToUTC(k) {
  const [y, m, d] = k.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Días de a hasta b (b - a). Inmune a cambios de horario. */
export function daysBetween(a, b) {
  return Math.round((keyToUTC(b) - keyToUTC(a)) / 86400000);
}

export function addDays(k, n) {
  return new Date(keyToUTC(k) + n * 86400000).toISOString().slice(0, 10);
}

export function isValidDateKey(k) {
  if (typeof k !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return false;
  const t = keyToUTC(k);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === k;
}

const dtfCache = new Map();
function dtf(opts) {
  const key = JSON.stringify(opts);
  if (!dtfCache.has(key)) dtfCache.set(key, new Intl.DateTimeFormat('es-AR', { timeZone: 'UTC', ...opts }));
  return dtfCache.get(key);
}
const clean = (s) => s.replace(/\./g, '').replace(/,/g, '').replace(/\s+de\s+/g, ' ');

/** "mar 8 dic" (con año si no es el año actual). */
export function formatDate(k, { weekday = true, year = 'auto' } = {}) {
  if (!k) return '';
  const showYear = year === true || (year === 'auto' && k.slice(0, 4) !== today().slice(0, 4));
  const opts = { day: 'numeric', month: 'short' };
  if (weekday) opts.weekday = 'short';
  if (showYear) opts.year = 'numeric';
  return clean(dtf(opts).format(new Date(keyToUTC(k))));
}

/** "Hoy", "Ayer" o "mar 8 dic". */
export function dayLabel(k) {
  const d = daysBetween(k, today());
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Ayer';
  return formatDate(k);
}

/** "martes 8 de diciembre" */
export function longDate(k) {
  return dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(keyToUTC(k))).replace(',', '');
}

/** "Diciembre 2026" */
export function monthLabel(k) {
  const s = dtf({ month: 'long', year: 'numeric' }).format(new Date(keyToUTC(k))).replace(' de ', ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "10 días", "6 semanas", "4 meses". */
export function durationText(days) {
  if (days < 14) return `${days} ${days === 1 ? 'día' : 'días'}`;
  if (days < 90) return `${Math.round(days / 7)} semanas`;
  return `${Math.round(days / 30.4)} meses`;
}

export function timeHM(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- Números ----------
const nfCache = new Map();
export function fmtNum(n, maxDec = 1) {
  if (n == null || Number.isNaN(n)) return '–';
  if (!nfCache.has(maxDec)) nfCache.set(maxDec, new Intl.NumberFormat('es-AR', { maximumFractionDigits: maxDec }));
  return nfCache.get(maxDec).format(n);
}
export const fmtKg = (n) => fmtNum(n, 2);

/** Acepta "42,5" o "42.5". Devuelve null si no es un número. */
export function parseNum(s) {
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  if (s == null) return null;
  const t = String(s).trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const roundTo = (n, step = 0.01) => Math.round(Math.round(n / step) * step * 1000) / 1000;

export function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${fmtNum(bytes / 1024, 0)} KB`;
  return `${fmtNum(bytes / 1024 / 1024, 1)} MB`;
}

// ---------- HTML ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
