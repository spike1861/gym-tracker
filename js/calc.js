// Cálculos puros (sin DOM ni base de datos). Todo lo testeable vive acá.
import { fmtKg } from './util.js';

export const MAX_REPS_FOR_1RM = 15;

/** 1RM estimado (Epley). null si no se puede estimar con confianza. */
export function e1rm(weight, reps) {
  if (!(weight > 0) || !(reps >= 1) || reps > MAX_REPS_FOR_1RM) return null;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

/** Devuelve una función fecha → peso corporal (el último registrado hasta esa fecha). */
export function makeBodyweightLookup(entries) {
  const sorted = entries
    .filter((e) => e.kg > 0 && e.date)
    .sort((a, b) => (a.date === b.date ? (a.time || '').localeCompare(b.time || '') : a.date < b.date ? -1 : 1));
  return (dateKey) => {
    if (!sorted.length) return null;
    let lo = 0, hi = sorted.length - 1, best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].date <= dateKey) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return sorted[best >= 0 ? best : 0].kg;
  };
}

/** Carga real de una serie: con peso = kg; peso corporal = peso corporal + lastre. */
export function effectiveLoad(set, exercise, bodyweightKg) {
  const w = Number(set.weight) || 0;
  if (exercise?.kind === 'bodyweight') return bodyweightKg > 0 ? bodyweightKg + w : null;
  return w > 0 ? w : null;
}

export function setVolume(set, exercise, bodyweightKg) {
  const load = effectiveLoad(set, exercise, bodyweightKg);
  return load && set.reps > 0 ? load * set.reps : 0;
}

export function setE1rm(set, exercise, bodyweightKg) {
  const load = effectiveLoad(set, exercise, bodyweightKg);
  return load ? e1rm(load, set.reps) : null;
}

/** Orden cronológico de sesiones: fecha y, dentro del mismo día, hora de inicio. */
export const sessionKey = (s) => `${s.date}|${s.startedAt || s.createdAt || ''}`;

/**
 * Índice ejercicio → [{session, sets}] en orden cronológico, solo series hechas.
 */
export function indexByExercise(sets, sessions) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const groups = new Map(); // `${exerciseId}|${sessionId}` -> entry
  for (const st of sets) {
    if (!st.done) continue;
    const s = byId.get(st.sessionId);
    if (!s) continue;
    const k = st.exerciseId + '|' + s.id;
    if (!groups.has(k)) groups.set(k, { exerciseId: st.exerciseId, session: s, sets: [] });
    groups.get(k).sets.push(st);
  }
  const idx = new Map();
  for (const g of groups.values()) {
    g.sets.sort((a, b) => a.order - b.order);
    if (!idx.has(g.exerciseId)) idx.set(g.exerciseId, []);
    idx.get(g.exerciseId).push({ session: g.session, sets: g.sets });
  }
  for (const list of idx.values()) list.sort((a, b) => (sessionKey(a.session) < sessionKey(b.session) ? -1 : 1));
  return idx;
}

/** Última vez que se hizo el ejercicio antes de `current` (sesión), o la última en general. */
export function lastFromIndex(idx, exerciseId, current = null) {
  const list = idx.get(exerciseId);
  if (!list) return null;
  const curKey = current ? sessionKey(current) : null;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (current && e.session.id === current.id) continue;
    if (curKey && sessionKey(e.session) >= curKey) continue;
    return e;
  }
  return null;
}

export function lastPerformance({ exerciseId, sets, sessions, current = null }) {
  return lastFromIndex(indexByExercise(sets, sessions), exerciseId, current);
}

/** Valores iniciales de las series: lo de la última vez, o el plan de la plantilla. */
export function prefillSets(last, { sets = 3, reps = 10 } = {}) {
  if (last && last.sets.length) return last.sets.map((s) => ({ weight: s.weight, reps: s.reps }));
  return Array.from({ length: Math.max(1, sets) }, () => ({ weight: 0, reps }));
}

export function kgText(weight, exercise) {
  if (exercise?.kind === 'bodyweight') return weight > 0 ? `+${fmtKg(weight)} kg` : 'corporal';
  return `${fmtKg(weight)} kg`;
}

/** "3×10 · 40 kg", "10-10-8 · 40 kg" o "40 kg×10, 42,5 kg×8". */
export function summarizeSets(sets, exercise) {
  if (!sets.length) return '';
  const w0 = sets[0].weight;
  const sameW = sets.every((s) => s.weight === w0);
  if (sameW && sets.every((s) => s.reps === sets[0].reps)) return `${sets.length}×${sets[0].reps} · ${kgText(w0, exercise)}`;
  if (sameW) return `${sets.map((s) => s.reps).join('-')} · ${kgText(w0, exercise)}`;
  return sets.map((s) => `${kgText(s.weight, exercise)}×${s.reps}`).join(', ');
}

/** Resumen de una sesión (solo series hechas). */
export function sessionStats(sessionSets, exMap, bodyweightKg) {
  const done = sessionSets.filter((s) => s.done);
  let volume = 0;
  const exercises = new Set();
  for (const s of done) {
    exercises.add(s.exerciseId);
    volume += setVolume(s, exMap.get(s.exerciseId), bodyweightKg);
  }
  return { sets: done.length, exercises: exercises.size, volume };
}

/** Plantilla siguiente en la rotación (después de la última usada). */
export function suggestNextTemplate(sessions, templates) {
  const tpls = [...templates].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!tpls.length) return null;
  const ids = new Set(tpls.map((t) => t.id));
  const last = sessions
    .filter((s) => s.templateId && ids.has(s.templateId))
    .sort((a, b) => (sessionKey(a) < sessionKey(b) ? 1 : -1))[0];
  if (!last) return tpls[0].id;
  const i = tpls.findIndex((t) => t.id === last.templateId);
  return tpls[(i + 1) % tpls.length].id;
}

export function lastDateForTemplate(sessions, templateId) {
  let best = null;
  for (const s of sessions) if (s.templateId === templateId && (!best || s.date > best)) best = s.date;
  return best;
}

/**
 * Regresión lineal simple (mínimos cuadrados).
 * Devuelve { slope, intercept, se (error de la pendiente), sigma (desvío de los residuos), n, mx, sxx, sse } o null.
 */
export function linearFit(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx < 1e-12) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - (intercept + slope * xs[i])) ** 2;
  const sigma = n > 2 ? Math.sqrt(sse / (n - 2)) : Infinity;
  return { slope, intercept, se: sigma / Math.sqrt(sxx), sigma, n, mx, sxx, sse };
}
