// IndexedDB: esquema versionado con migraciones, copias de seguridad automáticas y export.
import { uid, nowISO } from './util.js';
import { DEFAULT_EXERCISES, DEFAULT_TEMPLATES, DEFAULT_FOODS, ROUTINE_EXERCISES, ROUTINE_TEMPLATES } from './defaults.js';

export const DB_NAME = 'gym-tracker';
const SAFETY_DB = 'gym-tracker-safety';
const MAX_SNAPSHOTS = 5;

/**
 * Migraciones. Para agregar algo: sumar un objeto al final con version + 1.
 *  - stores: stores nuevos que crea esta versión
 *  - schema(db, tx): crea stores / índices
 *  - transform: { store: (record) => record | null }  — cambia registros existentes.
 *    Se aplica en la base y también al importar un backup de una versión anterior.
 */
export const MIGRATIONS = [
  {
    version: 1,
    description: 'Esquema inicial',
    stores: ['exercises', 'templates', 'sessions', 'sets', 'bodyweight', 'meta'],
    schema(db, tx) {
      db.createObjectStore('exercises', { keyPath: 'id' });
      db.createObjectStore('templates', { keyPath: 'id' });
      db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('date', 'date');
      const sets = db.createObjectStore('sets', { keyPath: 'id' });
      sets.createIndex('sessionId', 'sessionId');
      sets.createIndex('exerciseId', 'exerciseId');
      db.createObjectStore('bodyweight', { keyPath: 'id' }).createIndex('date', 'date');
      db.createObjectStore('meta', { keyPath: 'key' });
      const now = nowISO();
      for (const e of DEFAULT_EXERCISES) tx.objectStore('exercises').put({ ...e, createdAt: now, updatedAt: now });
      for (const t of DEFAULT_TEMPLATES) tx.objectStore('templates').put({ ...t, createdAt: now, updatedAt: now });
    },
  },
  {
    version: 2,
    description: 'Comidas y comidas frecuentes',
    stores: ['meals', 'foods'],
    schema(db, tx) {
      db.createObjectStore('meals', { keyPath: 'id' }).createIndex('date', 'date');
      db.createObjectStore('foods', { keyPath: 'id' });
      for (const f of this.seed.foods()) tx.objectStore('foods').put(f);
    },
    // Datos iniciales de los stores nuevos: también se agregan al importar un backup anterior a esta versión.
    seed: {
      foods: (now = nowISO()) => DEFAULT_FOODS.map((f) => ({ ...f, createdAt: now, updatedAt: now })),
    },
  },
  {
    version: 3,
    description: 'Textos originales (registro con IA y pendientes)',
    stores: ['inputs'],
    schema(db) {
      // {id, text, createdAt, status: 'pending'|'saved'|'manual'|'discarded', error, savedRefs[], model}
      db.createObjectStore('inputs', { keyPath: 'id' }).createIndex('status', 'status');
    },
  },
  {
    version: 4,
    description: 'Rutinas del usuario: Push, Espalda, Piernas 1 y Piernas 2',
    async data(tx) {
      // Lee lo que hay y escribe dentro de la misma transacción de la actualización (no borra nada).
      const [exs, tpls] = await Promise.all([reqP(tx.objectStore('exercises').getAll()), reqP(tx.objectStore('templates').getAll())]);
      const out = applyRoutines(exs, tpls, nowISO());
      for (const x of out.exercises) tx.objectStore('exercises').put(x);
      for (const t of out.templates) tx.objectStore('templates').put(t);
    },
  },
  {
    version: 5,
    description: 'Shrugs en Espalda',
    async data(tx) {
      const [exs, tpls] = await Promise.all([reqP(tx.objectStore('exercises').getAll()), reqP(tx.objectStore('templates').getAll())]);
      const out = addToTemplate(exs, tpls, { exerciseId: 'ex-encogimientos', templateId: 'tpl-pull', before: ['ex-curl-martillo', 'ex-curl-barra'], now: nowISO() });
      for (const x of out.exercises) tx.objectStore('exercises').put(x);
      for (const t of out.templates) tx.objectStore('templates').put(t);
    },
  },
];

const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Carga las rutinas del usuario sobre lo que ya hay (puro, testeado).
 * - Ejercicios: si existe con ese id, o con el mismo nombre/alias (por ej. creado con palabras), se reutiliza:
 *   se suman los alias, se desarchiva y solo cambia el nombre si `rename`. Sus ajustes (salto, descanso) se respetan.
 *   Si no existe, se crea.
 * - Plantillas: se escriben las de la rutina (mismos ids que las de ejemplo, así el historial sigue igual).
 *   Las demás plantillas no se tocan.
 * Devuelve solo los registros a escribir.
 */
/** Busca un ejercicio por id, nombre o alias. */
function findExercise(exercises, def) {
  const keys = new Set([def.name, ...(def.aliases || [])].map(normName));
  return exercises.find((e) => e.id === def.id) || exercises.find((e) => [e.name, ...(e.aliases || [])].some((n) => keys.has(normName(n)))) || null;
}

/**
 * Agrega un ejercicio de ROUTINE_EXERCISES a una plantilla, antes del primero de `before` que esté (si no, al final).
 * Crea el ejercicio solo si no existe (por id, nombre o alias). No toca el resto de la plantilla.
 * Si la plantilla no existe o ya lo tiene, no hace nada con ella.
 */
export function addToTemplate(exercises, templates, { exerciseId, templateId, before = [], sets = 3, reps = 10, now }) {
  const { rename, ...def } = ROUTINE_EXERCISES.find((e) => e.id === exerciseId);
  const cur = findExercise(exercises, def);
  const outEx = [];
  if (!cur) outEx.push({ ...def, createdAt: now, updatedAt: now });
  else if (cur.archived) outEx.push({ ...cur, archived: false, updatedAt: now });
  const id = cur ? cur.id : def.id;
  const tpl = templates.find((t) => t.id === templateId);
  if (!tpl || tpl.items.some((i) => i.exerciseId === id)) return { exercises: outEx, templates: [] };
  const items = [...tpl.items];
  const at = items.findIndex((i) => before.includes(i.exerciseId));
  items.splice(at < 0 ? items.length : at, 0, { exerciseId: id, sets, reps });
  return { exercises: outEx, templates: [{ ...tpl, items, updatedAt: now }] };
}

export function applyRoutines(exercises, templates, now) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const byName = new Map();
  for (const e of exercises) for (const n of [e.name, ...(e.aliases || [])]) if (!byName.has(normName(n))) byName.set(normName(n), e);
  const idMap = new Map();
  const outEx = [];
  for (const { rename, ...def } of ROUTINE_EXERCISES) {
    const cur = byId.get(def.id) || [def.name, ...def.aliases].map((n) => byName.get(normName(n))).find(Boolean);
    if (cur) {
      const aliases = [...(cur.aliases || [])];
      for (const a of [...def.aliases, ...(cur.name !== def.name ? [def.name] : [])]) if (!aliases.some((x) => normName(x) === normName(a))) aliases.push(a);
      const name = rename && cur.id === def.id ? def.name : cur.name;
      outEx.push({ ...cur, name, aliases: aliases.filter((a) => normName(a) !== normName(name)), archived: false, updatedAt: now });
      idMap.set(def.id, cur.id);
    } else {
      outEx.push({ ...def, createdAt: now, updatedAt: now });
      idMap.set(def.id, def.id);
    }
  }
  const tplById = new Map(templates.map((t) => [t.id, t]));
  const outTpl = ROUTINE_TEMPLATES.map((t) => ({
    ...t,
    items: t.items.map((i) => ({ ...i, exerciseId: idMap.get(i.exerciseId) || i.exerciseId })),
    createdAt: tplById.get(t.id)?.createdAt || now,
    updatedAt: now,
  }));
  return { exercises: outEx, templates: outTpl };
}

export const DB_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
export const storesFor = (migrations) => [...new Set(migrations.flatMap((m) => m.stores || []))];
export const STORES = storesFor(MIGRATIONS);
export const keyFieldOf = (store) => (store === 'meta' ? 'key' : 'id');

// ---------- helpers ----------
export const reqP = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export const txDone = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
  });

function runTransforms(tx, transform) {
  for (const [store, fn] of Object.entries(transform || {})) {
    const req = tx.objectStore(store).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const out = fn(structuredClone(c.value));
      if (out === null) c.delete();
      else c.update(out);
      c.continue();
    };
  }
}

/** Abre (y migra si hace falta) una base con la lista de migraciones dada. */
export function openDatabase(name, migrations) {
  const version = migrations[migrations.length - 1].version;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      const tx = req.transaction;
      const pending = migrations.filter((m) => m.version > e.oldVersion);
      for (const m of pending) {
        m.schema?.(db, tx, e.oldVersion);
        runTransforms(tx, m.transform);
      }
      // Cambios de datos (`data`): uno después del otro, cada uno ve lo que escribió el anterior.
      // Corren dentro de la transacción de la actualización; si alguno falla, se aborta todo (no queda a medias).
      pending
        .filter((m) => m.data)
        .reduce((p, m) => p.then(() => m.data(tx)), Promise.resolve())
        .catch((err) => { console.error('Migración fallida', err); try { tx.abort(); } catch { /* ya terminó */ } });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('IndexedDB bloqueada: cerrá otras pestañas de la app.');
  });
}

function openRaw(name, version) {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open(name, version) : indexedDB.open(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function dumpDatabase(db) {
  const names = [...db.objectStoreNames];
  if (!names.length) return {};
  const tx = db.transaction(names, 'readonly');
  const out = {};
  await Promise.all(names.map(async (n) => (out[n] = await reqP(tx.objectStore(n).getAll()))));
  return out;
}

/** Antes de una migración, guarda una copia de todo en la base de seguridad. */
async function snapshotBeforeUpgrade() {
  if (!indexedDB.databases) return;
  try {
    const info = (await indexedDB.databases()).find((d) => d.name === DB_NAME);
    if (!info || !info.version || info.version >= DB_VERSION) return;
    const old = await openRaw(DB_NAME, info.version);
    const stores = await dumpDatabase(old);
    old.close();
    await saveSnapshot(
      { app: 'gym-tracker', schemaVersion: info.version, exportedAt: nowISO(), stores },
      `Antes de actualizar los datos (v${info.version} → v${DB_VERSION})`,
    );
  } catch (err) {
    console.error('No se pudo guardar la copia previa a la migración', err);
  }
}

let dbPromise = null;
export function openDB() {
  if (!dbPromise) {
    dbPromise = (async () => {
      await snapshotBeforeUpgrade();
      const db = await openDatabase(DB_NAME, MIGRATIONS);
      db.onversionchange = () => {
        db.close();
        location.reload();
      };
      return db;
    })();
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

// ---------- CRUD ----------
function stamp(rec) {
  const now = nowISO();
  return { ...rec, createdAt: rec.createdAt || now, updatedAt: now };
}

export async function getAll(store) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).getAll());
}
export async function get(store, key) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).get(key));
}
export async function getByIndex(store, index, value) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).index(index).getAll(value));
}

/** Guarda un registro (actualiza updatedAt). Devuelve el registro guardado. */
export async function put(store, rec) {
  const db = await openDB();
  const r = stamp(rec);
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(r);
  await txDone(tx);
  Object.assign(rec, r);
  return r;
}

export async function putMany(store, recs) {
  if (!recs.length) return [];
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const out = recs.map((rec) => {
    const r = stamp(rec);
    Object.assign(rec, r);
    tx.objectStore(store).put(r);
    return r;
  });
  await txDone(tx);
  return out;
}

export async function del(store, key) {
  return delMany(store, [key]);
}
export async function delMany(store, keys) {
  if (!keys.length) return;
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  for (const k of keys) tx.objectStore(store).delete(k);
  await txDone(tx);
}

export async function getMeta(key, fallback = null) {
  const r = await get('meta', key);
  return r ? r.value : fallback;
}
export async function setMeta(key, value) {
  return put('meta', { key, value });
}

// ---------- export / import ----------
export async function exportData() {
  const db = await openDB();
  const stores = await dumpDatabase(db);
  return { app: 'gym-tracker', kind: 'backup', schemaVersion: DB_VERSION, exportedAt: nowISO(), stores };
}

/**
 * Escribe registros tal cual (sin tocar updatedAt). Con clear:true vacía primero
 * todos los stores conocidos. Todo en una sola transacción: o entra todo o nada.
 */
export async function writeStores(stores, { clear = false } = {}) {
  const db = await openDB();
  const names = STORES.filter((n) => db.objectStoreNames.contains(n));
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) {
    const os = tx.objectStore(n);
    if (clear) os.clear();
    for (const r of stores[n] || []) os.put(r);
  }
  await txDone(tx);
}

/** Aplica las transformaciones de migración a un backup de una versión anterior. */
export function migrateDump(stores, fromVersion, migrations = MIGRATIONS) {
  const out = {};
  for (const [k, v] of Object.entries(stores || {})) out[k] = Array.isArray(v) ? v.map((r) => structuredClone(r)) : v;
  for (const m of migrations) {
    if (m.version <= fromVersion) continue;
    for (const [store, fn] of Object.entries(m.transform || {})) {
      if (!Array.isArray(out[store])) continue;
      out[store] = out[store].map((r) => fn(r)).filter((r) => r !== null);
    }
    // Fecha antigua: al combinar, lo sembrado nunca pisa lo que el usuario ya editó.
    for (const [store, make] of Object.entries(m.seed || {})) {
      if (!Array.isArray(out[store])) out[store] = make('2000-01-01T00:00:00.000Z');
    }
  }
  return out;
}

// ---------- copias de seguridad automáticas ----------
function openSafety() {
  return openDatabase(SAFETY_DB, [
    { version: 1, schema: (db) => db.createObjectStore('snapshots', { keyPath: 'id' }) },
  ]);
}

export async function saveSnapshot(data, reason) {
  const db = await openSafety();
  try {
    const tx = db.transaction('snapshots', 'readwrite');
    const os = tx.objectStore('snapshots');
    os.put({ id: uid(), createdAt: nowISO(), reason, data });
    const all = await reqP(os.getAll());
    all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    for (const old of all.slice(MAX_SNAPSHOTS)) os.delete(old.id);
    await txDone(tx);
  } finally {
    db.close();
  }
}

export async function listSnapshots() {
  const db = await openSafety();
  try {
    const all = await reqP(db.transaction('snapshots').objectStore('snapshots').getAll());
    return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } finally {
    db.close();
  }
}

// ---------- almacenamiento ----------
export async function requestPersist() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function storageInfo() {
  const out = { persisted: null, usage: null };
  try {
    if (navigator.storage?.persisted) out.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) out.usage = (await navigator.storage.estimate()).usage ?? null;
  } catch { /* sin datos */ }
  return out;
}
