// Operaciones de dominio sobre la base (sesiones, series, peso, ajustes).
import * as db from './db.js';
import { uid, nowISO, today, timeHM, toDateKey } from './util.js';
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
  const [exercises, templates, sessions, sets, bodyweight, meals, foods, inputs] = await Promise.all(
    ['exercises', 'templates', 'sessions', 'sets', 'bodyweight', 'meals', 'foods', 'inputs'].map((s) => db.getAll(s)),
  );
  templates.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  exercises.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { exercises, templates, sessions, sets, bodyweight, meals, foods, inputs };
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

/** Guarda como frecuente una comida sugerida (repetida). Devuelve la frecuente creada. */
export async function saveLearnedFood(l, order = 0) {
  return db.put('foods', {
    id: 'food-' + uid(), name: l.name, portion: l.portion || '1 porción',
    kcal: l.kcal ?? null, protein: l.protein ?? null, fat: l.fat ?? null, carbs: l.carbs ?? null,
    order, uses: l.times || 0, lastUsedAt: null, aliases: [],
  });
}

/** Registra una comida frecuente en un toque y la marca como usada. */
export async function addFoodMeal(food, { date = today(), qty = 1, time = timeHM() } = {}) {
  const meal = await saveMeal({ date, time, name: food.name, qty, foodId: food.id, ...scaleFood(food, qty) });
  await db.put('foods', { ...food, uses: (food.uses || 0) + 1, lastUsedAt: nowISO() });
  return meal;
}

// ---------- textos originales (registro con IA / pendientes) ----------
const SLOT_TIMES = { desayuno: '08:30', almuerzo: '13:00', merienda: '17:30', cena: '21:00', snack: '11:00' };
/** Guarda el texto tal cual, con fecha y hora, ANTES de intentar nada con la IA: así nunca se pierde. */
export async function saveInput(text) {
  return db.put('inputs', { id: uid(), text: text.trim(), status: 'pending', error: null, draft: null, savedRefs: [], model: null });
}

export async function updateInput(input, patch) {
  return db.put('inputs', { ...input, ...patch });
}

/** Fecha y hora locales en que se escribió el texto ("ayer" es relativo a ese día, aunque se procese después). */
export function inputMoment(input) {
  const d = new Date(input.createdAt);
  return { date: toDateKey(d), time: timeHM(d) };
}

/**
 * Guarda los registros que el usuario confirmó en la revisión. Crea los ejercicios nuevos.
 * Devuelve las referencias guardadas ({store, id}) y marca el texto como guardado.
 */
export async function saveAIEntries(input, entries, model = null) {
  const refs = [];
  const exercises = await db.getAll('exercises');
  const created = new Map(); // nombre normalizado → id (un mismo ejercicio nuevo en varias entradas = uno solo)
  const normName = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const exerciseIdFor = async (ex) => {
    if (ex.exerciseId) return ex.exerciseId;
    const k = normName(ex.name);
    const existing = exercises.find((e) => normName(e.name) === k);
    if (existing) return existing.id;
    if (created.has(k)) return created.get(k);
    const rec = { id: 'ex-' + uid(), name: ex.name, muscle: ex.muscle || 'otro', kind: 'weight', increment: 2.5, restSec: null, aliases: [], archived: false };
    await db.put('exercises', rec);
    created.set(k, rec.id);
    refs.push({ store: 'exercises', id: rec.id });
    return rec.id;
  };
  const at = inputMoment(input);
  for (const e of entries) {
    if (e.type === 'workout') {
      const session = {
        id: uid(), date: e.date, name: e.name, templateId: e.templateId || null, status: 'done',
        startedAt: `${e.date}T${e.date === at.date ? at.time : '12:00'}:00`, endedAt: `${e.date}T${e.date === at.date ? at.time : '12:00'}:00`,
        note: e.note || '', source: 'ai', exerciseIds: [], inputId: input.id,
      };
      const sets = [];
      for (const ex of e.exercises) {
        const exId = await exerciseIdFor(ex);
        if (!session.exerciseIds.includes(exId)) session.exerciseIds.push(exId);
        const startOrder = sets.filter((x) => x.exerciseId === exId).length;
        sets.push(...makeSets(session.id, exId, ex.sets.map((s) => ({ ...s, done: true })), startOrder));
      }
      await db.put('sessions', session);
      await db.putMany('sets', sets);
      refs.push({ store: 'sessions', id: session.id });
    } else if (e.type === 'meal') {
      // Sin hora: la del texto si es de ese momento del día; si no, una hora típica del momento.
      const time = e.time || (e.date === at.date && slotForTime(at.time) === e.slot ? at.time : SLOT_TIMES[e.slot] || '13:00');
      const { portion, include, ...meal } = e;
      const m = await saveMeal({ ...meal, time, note: portion || '', source: 'ai', rawText: input.text });
      refs.push({ store: 'meals', id: m.id });
    } else if (e.type === 'bodyweight') {
      const b = await saveBodyweight({ kg: e.kg, date: e.date, time: e.date === at.date ? at.time : '', note: '' });
      refs.push({ store: 'bodyweight', id: b.id });
    }
  }
  await updateInput(input, { status: 'saved', savedRefs: refs, error: null, draft: null, model });
  return refs;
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
