// Backup: validar, combinar y migrar backups; exportar CSV; compartir archivos.
import * as db from './db.js';
import { today, nowISO } from './util.js';
import { effectiveLoad, e1rm, makeBodyweightLookup, sessionKey } from './calc.js';
import { MUSCLES } from './defaults.js';

export const APP_ID = 'gym-tracker';

// ---------- funciones puras (testeadas) ----------
export function validateBackup(obj, currentVersion = db.DB_VERSION) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, errors: ['El archivo no es un backup válido.'], counts: {} };
  const errors = [];
  if (obj.app !== APP_ID) errors.push('No parece un backup de esta app.');
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) errors.push('Falta la versión de los datos.');
  else if (v > currentVersion) errors.push(`El backup es de una versión más nueva de la app (datos v${v}). Actualizá la app antes de importarlo.`);
  const counts = {};
  if (!obj.stores || typeof obj.stores !== 'object') errors.push('El backup no tiene datos.');
  else {
    for (const [name, recs] of Object.entries(obj.stores)) {
      if (!Array.isArray(recs)) { errors.push(`"${name}" no es una lista.`); continue; }
      counts[name] = recs.length;
      const kf = db.keyFieldOf(name);
      const bad = recs.filter((r) => !r || typeof r !== 'object' || r[kf] == null).length;
      if (bad) errors.push(`${bad} registro(s) sin identificador en "${name}".`);
    }
  }
  return { ok: errors.length === 0, errors, counts, version: v, exportedAt: obj.exportedAt };
}

/** Registros de `incoming` que hay que escribir: los nuevos y los más recientes (por updatedAt). */
export function mergeRecords(existing, incoming, keyField = 'id') {
  const map = new Map(existing.map((r) => [r[keyField], r]));
  const out = [];
  for (const r of incoming) {
    const cur = map.get(r[keyField]);
    if (!cur) { out.push(r); continue; }
    const a = Date.parse(cur.updatedAt || '') || 0;
    const b = Date.parse(r.updatedAt || '') || 0;
    if (b > a) out.push(r);
  }
  return out;
}

export function csvEscape(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCSV(header, rows) {
  return '﻿' + [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}

const r2 = (n) => (n == null ? '' : Math.round(n * 100) / 100);

export function setsCSV({ sessions, sets, exercises, bodyweight }) {
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const sMap = new Map(sessions.map((s) => [s.id, s]));
  const bw = makeBodyweightLookup(bodyweight);
  const done = sets.filter((s) => s.done && sMap.has(s.sessionId));
  const exOrder = (sess, exId) => {
    const i = (sess.exerciseIds || []).indexOf(exId);
    return i < 0 ? 999 : i;
  };
  done.sort((a, b) => {
    const sa = sMap.get(a.sessionId), sb = sMap.get(b.sessionId);
    if (sa.id !== sb.id) return sessionKey(sa) < sessionKey(sb) ? -1 : 1;
    return exOrder(sa, a.exerciseId) - exOrder(sb, b.exerciseId) || a.order - b.order;
  });
  const counters = new Map();
  const rows = done.map((st) => {
    const s = sMap.get(st.sessionId);
    const ex = exMap.get(st.exerciseId);
    const k = s.id + '|' + st.exerciseId;
    counters.set(k, (counters.get(k) || 0) + 1);
    const load = effectiveLoad(st, ex, bw(s.date));
    return [s.date, s.name, ex?.name ?? st.exerciseId, MUSCLES[ex?.muscle] ?? '', counters.get(k), r2(st.weight), st.reps, r2(load), r2(load ? load * st.reps : null), r2(load ? e1rm(load, st.reps) : null)];
  });
  return toCSV(['fecha', 'entrenamiento', 'ejercicio', 'grupo', 'serie', 'kg', 'reps', 'carga_efectiva_kg', 'volumen_kg', 'e1rm_kg'], rows);
}

export function bodyweightCSV(bodyweight) {
  const rows = [...bodyweight]
    .sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? -1 : 1))
    .map((b) => [b.date, b.time || '', r2(b.kg), b.note || '']);
  return toCSV(['fecha', 'hora', 'kg', 'nota'], rows);
}

const SLOT_LABEL = { desayuno: 'Desayuno', almuerzo: 'Almuerzo', merienda: 'Merienda', cena: 'Cena', snack: 'Snack' };
export function mealsCSV(meals) {
  const rows = [...meals]
    .sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? -1 : 1))
    .map((m) => [m.date, m.time || '', SLOT_LABEL[m.slot] || m.slot || '', m.name, m.qty ?? '', m.kcal ?? '', m.protein ?? '', m.carbs ?? '', m.fat ?? '', m.source || '', m.note || '']);
  return toCSV(['fecha', 'hora', 'momento', 'comida', 'porciones', 'kcal', 'proteina_g', 'carbohidratos_g', 'grasas_g', 'origen', 'nota'], rows);
}

// ---------- archivos ----------
export async function prepareBackupFile(data) {
  const d = data || (await db.exportData());
  return { file: new File([JSON.stringify(d)], `gym-backup-${today()}.json`, { type: 'application/json' }), data: d };
}

export async function prepareCSVFiles() {
  const all = Object.fromEntries(await Promise.all(['sessions', 'sets', 'exercises', 'bodyweight', 'meals'].map(async (s) => [s, await db.getAll(s)])));
  const files = [
    new File([setsCSV(all)], `gym-series-${today()}.csv`, { type: 'text/csv' }),
    new File([bodyweightCSV(all.bodyweight)], `gym-peso-${today()}.csv`, { type: 'text/csv' }),
  ];
  if (all.meals.length) files.push(new File([mealsCSV(all.meals)], `gym-comidas-${today()}.csv`, { type: 'text/csv' }));
  return files;
}

/**
 * Abre la hoja de compartir de iOS (o descarga si no existe). Llamar directo desde un toque.
 * Devuelve 'shared' | 'downloaded' | 'cancelled'.
 */
export async function shareFiles(files, title = 'Backup') {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
      console.warn('share falló, descargo', e);
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return 'downloaded';
}

export const markBackupDone = () => db.setMeta('lastBackupAt', nowISO());

export async function readBackupFile(file) {
  let obj;
  try {
    obj = JSON.parse(await file.text());
  } catch {
    return { ok: false, errors: ['El archivo no es un JSON válido.'], counts: {} };
  }
  return { ...validateBackup(obj), data: obj };
}

/** Importa un backup ya validado. mode: 'merge' | 'replace'. Siempre guarda una copia antes. */
export async function importBackup(obj, mode) {
  const current = await db.exportData();
  await db.saveSnapshot(current, mode === 'replace' ? 'Antes de reemplazar con un backup' : 'Antes de combinar con un backup');
  const migrated = db.migrateDump(obj.stores, obj.schemaVersion);
  const stores = {};
  for (const n of db.STORES) if (Array.isArray(migrated[n])) stores[n] = migrated[n];
  if (mode === 'replace') {
    await db.writeStores(stores, { clear: true });
    return { written: Object.values(stores).reduce((a, l) => a + l.length, 0) };
  }
  const toWrite = {};
  let written = 0;
  for (const [n, recs] of Object.entries(stores)) {
    toWrite[n] = mergeRecords(current.stores[n] || [], recs, db.keyFieldOf(n));
    written += toWrite[n].length;
  }
  await db.writeStores(toWrite, { clear: false });
  return { written };
}
