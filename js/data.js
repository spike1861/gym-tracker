// Operaciones de dominio sobre la base (sesiones, series, peso, ajustes).
import * as db from './db.js';
import { uid, nowISO, today, timeHM } from './util.js';
import { DEFAULT_SETTINGS } from './defaults.js';
import { indexByExercise, lastFromIndex, prefillSets, sessionKey } from './calc.js';
import { scaleFood, slotForTime } from './nutrition.js';

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(await db.getMeta('settings', {})) };
}
export async function saveSettings(patch) {
  const cur = await db.getMeta('settings', {});
  await db.setMeta('settings', { ...cur, ...patch });
}

export async function loadAll() {
  const [exercises, templates, sessions, sets, bodyweight, meals, foods] = await Promise.all(
    ['exercises', 'templates', 'sessions', 'sets', 'bodyweight', 'meals', 'foods'].map((s) => db.getAll(s)),
  );
  templates.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  exercises.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { exercises, templates, sessions, sets, bodyweight, meals, foods };
}

export const exMapOf = (list) => new Map(list.map((e) => [e.id, e]));

export function activeSessionOf(sessions) {
  return sessions.filter((s) => s.status === 'active').sort((a, b) => (sessionKey(a) < sessionKey(b) ? 1 : -1))[0] || null;
}

export async function getActiveSession() {
  return activeSessionOf(await db.getAll('sessions'));
}

export function makeSets(sessionId, exerciseId, values, startOrder = 0) {
  return values.map((v, i) => ({
    id: uid(),
    sessionId,
    exerciseId,
    order: startOrder + i,
    weight: v.weight ?? 0,
    reps: v.reps ?? 0,
    done: !!v.done,
    doneAt: v.done ? nowISO() : null,
  }));
}

/** Crea una sesión activa desde una plantilla, con las series precargadas de la última vez. */
export async function startSession({ templateId = null, date = today(), name = '' } = {}) {
  const all = await loadAll();
  const tpl = all.templates.find((t) => t.id === templateId);
  const session = {
    id: uid(),
    date,
    name: name || tpl?.name || 'Entrenamiento libre',
    templateId: tpl?.id || null,
    status: 'active',
    startedAt: nowISO(),
    endedAt: null,
    note: '',
    source: 'manual',
    exerciseIds: [],
  };
  const idx = indexByExercise(all.sets, all.sessions);
  const exMap = exMapOf(all.exercises);
  const sets = [];
  for (const item of tpl?.items || []) {
    const ex = exMap.get(item.exerciseId);
    if (!ex || ex.archived || session.exerciseIds.includes(ex.id)) continue;
    session.exerciseIds.push(ex.id);
    sets.push(...makeSets(session.id, ex.id, prefillSets(lastFromIndex(idx, ex.id, session), item)));
  }
  await db.put('sessions', session);
  await db.putMany('sets', sets);
  return session;
}

/** Termina la sesión: descarta series sin marcar y ejercicios vacíos. */
export async function finishSession(session, sessionSets) {
  const undone = sessionSets.filter((s) => !s.done);
  await db.delMany('sets', undone.map((s) => s.id));
  const withSets = new Set(sessionSets.filter((s) => s.done).map((s) => s.exerciseId));
  session.exerciseIds = (session.exerciseIds || []).filter((id) => withSets.has(id));
  session.status = 'done';
  session.endedAt = nowISO();
  await db.put('sessions', session);
  return session;
}

export async function deleteSession(sessionId) {
  const sets = await db.getByIndex('sets', 'sessionId', sessionId);
  await db.delMany('sets', sets.map((s) => s.id));
  await db.del('sessions', sessionId);
}

export async function saveBodyweight({ id, kg, date = today(), time = timeHM(), note = '', createdAt }) {
  return db.put('bodyweight', { id: id || uid(), kg, date, time, note, createdAt });
}

// ---------- comidas ----------
export async function saveMeal(m) {
  const time = m.time || timeHM();
  return db.put('meals', {
    id: m.id || uid(),
    date: m.date || today(),
    time,
    slot: m.slot || slotForTime(time),
    name: m.name || 'Comida',
    kcal: m.kcal ?? null,
    protein: m.protein ?? null,
    fat: m.fat ?? null,
    carbs: m.carbs ?? null,
    qty: m.qty ?? null,
    foodId: m.foodId ?? null,
    source: m.source || 'manual',
    rawText: m.rawText ?? null,
    note: m.note || '',
    createdAt: m.createdAt,
  });
}

/** Registra una comida frecuente en un toque y la marca como usada. */
export async function addFoodMeal(food, { date = today(), qty = 1, time = timeHM() } = {}) {
  const meal = await saveMeal({ date, time, name: food.name, qty, foodId: food.id, ...scaleFood(food, qty) });
  await db.put('foods', { ...food, uses: (food.uses || 0) + 1, lastUsedAt: nowISO() });
  return meal;
}

/** ¿Conviene recordar un backup? (pasaron N días y hubo cambios desde el último) */
export function needsBackupReminder({ lastBackupAt, snoozeUntil, settings, all, now = new Date() }) {
  if (snoozeUntil && new Date(snoozeUntil) > now) return false;
  const latest = [...all.sessions, ...all.bodyweight, ...all.sets, ...(all.meals || [])]
    .map((r) => r.updatedAt || r.createdAt || '')
    .reduce((a, b) => (a > b ? a : b), '');
  if (!latest) return false;
  const days = settings.backupReminderDays ?? 21;
  const ref = lastBackupAt || [...all.sessions, ...all.bodyweight, ...(all.meals || [])].map((r) => r.createdAt || '').filter(Boolean).sort()[0];
  if (!ref) return false;
  if (lastBackupAt && latest <= lastBackupAt) return false;
  return (now - new Date(ref)) / 86400000 >= days;
}
