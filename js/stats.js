// Estadísticas para gráficas (puras, testeadas). Un día sin datos es un hueco, nunca un cero.
import { daysBetween, addDays, today } from './util.js';
import { setE1rm, setVolume, effectiveLoad, sessionKey } from './calc.js';

export const RANGES = [
  { key: '4s', label: '4 sem', days: 28 },
  { key: '3m', label: '3 meses', days: 91 },
  { key: '1a', label: '1 año', days: 365 },
  { key: 'todo', label: 'Todo', days: null },
];

/** Fecha inicial del rango. "Todo" arranca en el primer dato (o hace 4 semanas si no hay). */
export function rangeStart(key, end = today(), firstDate = null) {
  const r = RANGES.find((x) => x.key === key) || RANGES[1];
  if (r.days) return addDays(end, -(r.days - 1));
  return firstDate && firstDate < end ? firstDate : addDays(end, -27);
}

/** Lunes de la semana de una fecha. */
export function weekStart(k) {
  const [y, m, d] = k.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return addDays(k, -((dow + 6) % 7));
}

// Grupos para el volumen semanal: máximo 8 (una paleta categórica de 8 colores, sin repetir).
export const MUSCLE_BUCKETS = [
  { key: 'pecho', label: 'Pecho', muscles: ['pecho'] },
  { key: 'espalda', label: 'Espalda', muscles: ['espalda'] },
  { key: 'hombros', label: 'Hombros', muscles: ['hombros'] },
  { key: 'biceps', label: 'Bíceps', muscles: ['biceps'] },
  { key: 'triceps', label: 'Tríceps', muscles: ['triceps'] },
  { key: 'cuadriceps', label: 'Cuádriceps', muscles: ['cuadriceps'] },
  { key: 'posterior', label: 'Femoral y glúteos', muscles: ['isquios', 'gluteos'] },
  { key: 'otros', label: 'Otros', muscles: ['gemelos', 'core', 'otro'] },
];
export const bucketOf = (muscle) => (MUSCLE_BUCKETS.find((b) => b.muscles.includes(muscle)) || MUSCLE_BUCKETS[7]).key;

/** Junta series hechas con su sesión. */
function doneWithSession(sets, sessions) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const out = [];
  for (const st of sets) {
    if (!st.done) continue;
    const s = byId.get(st.sessionId);
    if (s) out.push([st, s]);
  }
  return out;
}

/**
 * Serie temporal de un ejercicio: un punto por sesión.
 * {date, sessionId, e1rm, best: {weight, reps}, maxWeight, volume, sets, maxReps}
 */
export function exerciseSeries(exerciseId, { sets, sessions, exMap, bw }) {
  const ex = exMap.get(exerciseId);
  const bySession = new Map();
  for (const [st, s] of doneWithSession(sets, sessions)) {
    if (st.exerciseId !== exerciseId) continue;
    if (!bySession.has(s.id)) bySession.set(s.id, { session: s, sets: [] });
    bySession.get(s.id).sets.push(st);
  }
  const points = [];
  for (const { session, sets: ss } of bySession.values()) {
    const bwKg = bw ? bw(session.date) : null;
    let e1 = null, best = null, maxWeight = null, maxReps = 0, volume = 0;
    for (const st of ss) {
      const v = setE1rm(st, ex, bwKg);
      if (v != null && (e1 == null || v > e1)) { e1 = v; best = { weight: st.weight, reps: st.reps }; }
      const load = effectiveLoad(st, ex, bwKg);
      if (load != null && (maxWeight == null || load > maxWeight)) maxWeight = load;
      maxReps = Math.max(maxReps, st.reps || 0);
      volume += setVolume(st, ex, bwKg);
    }
    points.push({ date: session.date, key: sessionKey(session), sessionId: session.id, e1rm: e1, best, maxWeight, volume, sets: ss.length, maxReps });
  }
  return points.sort((a, b) => (a.key < b.key ? -1 : 1));
}

/**
 * Inserta cortes entre puntos separados por más de maxGapDays,
 * para que la línea muestre el hueco en vez de unir los puntos.
 * Devuelve [[fecha, valor|null], ...].
 */
export function withGaps(points, getValue, maxGapDays = 28) {
  const out = [];
  let prev = null;
  for (const p of points) {
    const v = getValue(p);
    if (v == null) continue;
    if (prev && daysBetween(prev.date, p.date) > maxGapDays) out.push([addDays(prev.date, 1), null]);
    out.push([p.date, v]);
    prev = p;
  }
  return out;
}

/** Volumen (kg) y series por semana y grupo muscular, entre from y to. Semanas sin datos quedan vacías. */
export function weeklyMuscleVolume({ sets, sessions, exMap, bw, from, to }) {
  const weeks = [];
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) weeks.push(w);
  const idx = new Map(weeks.map((w, i) => [w, i]));
  const volume = Object.fromEntries(MUSCLE_BUCKETS.map((b) => [b.key, weeks.map(() => 0)]));
  const count = Object.fromEntries(MUSCLE_BUCKETS.map((b) => [b.key, weeks.map(() => 0)]));
  for (const [st, s] of doneWithSession(sets, sessions)) {
    if (s.date < from || s.date > to) continue;
    const i = idx.get(weekStart(s.date));
    if (i == null) continue;
    const ex = exMap.get(st.exerciseId);
    const b = bucketOf(ex?.muscle);
    volume[b][i] += setVolume(st, ex, bw ? bw(s.date) : null);
    count[b][i] += 1;
  }
  return { weeks, volume, count };
}

/**
 * Peso corporal con tendencia (promedio móvil exponencial por tiempo, vida media en días).
 * Funciona con pesajes irregulares; después de más de breakAfterDays sin datos la tendencia se corta y reinicia.
 */
export function bodyweightTrend(entries, { halfLifeDays = 7, breakAfterDays = 30 } = {}) {
  const sorted = entries.filter((e) => e.kg > 0).sort((a, b) => ((a.date + (a.time || '')) < (b.date + (b.time || '')) ? -1 : 1));
  const out = [];
  let trend = null, prevDate = null;
  for (const e of sorted) {
    const gap = prevDate ? daysBetween(prevDate, e.date) : 0;
    if (trend == null || gap > breakAfterDays) {
      trend = e.kg;
      out.push({ date: e.date, kg: e.kg, trend, restart: prevDate != null });
    } else {
      const alpha = 1 - Math.pow(0.5, Math.max(gap, 0.5) / halfLifeDays);
      trend = trend + alpha * (e.kg - trend);
      out.push({ date: e.date, kg: e.kg, trend, restart: false });
    }
    prevDate = e.date;
  }
  return out;
}

/** Actividad por día: Map fecha → {sets, volume, sessions: [nombres]} */
export function dailyActivity({ sets, sessions, exMap, bw }) {
  const map = new Map();
  for (const [st, s] of doneWithSession(sets, sessions)) {
    if (!map.has(s.date)) map.set(s.date, { sets: 0, volume: 0, sessions: new Set() });
    const d = map.get(s.date);
    d.sets += 1;
    d.volume += setVolume(st, exMap.get(st.exerciseId), bw ? bw(s.date) : null);
    d.sessions.add(s.name);
  }
  return map;
}

/**
 * Récords personales: sesiones donde el mejor 1RM estimado de un ejercicio supera a todos los anteriores.
 * La primera vez que se hace un ejercicio no cuenta como récord (es la referencia).
 */
export function personalRecords({ sets, sessions, exMap, bw, exerciseIds = null }) {
  const ids = exerciseIds || [...new Set(sets.filter((s) => s.done).map((s) => s.exerciseId))];
  const out = [];
  for (const id of ids) {
    let bestSoFar = null;
    for (const p of exerciseSeries(id, { sets, sessions, exMap, bw })) {
      if (p.e1rm == null) continue;
      if (bestSoFar != null && p.e1rm > bestSoFar + 0.01) {
        out.push({ date: p.date, key: p.key, exerciseId: id, e1rm: p.e1rm, prev: bestSoFar, best: p.best, sessionId: p.sessionId });
      }
      if (bestSoFar == null || p.e1rm > bestSoFar) bestSoFar = p.e1rm;
    }
  }
  return out.sort((a, b) => (a.key < b.key ? 1 : -1));
}

/** Resumen por ejercicio para la lista de Progreso. */
export function exerciseSummaries({ sets, sessions, exMap, bw, from }) {
  const ids = [...new Set(sets.filter((s) => s.done).map((s) => s.exerciseId))];
  return ids
    .map((id) => {
      const pts = exerciseSeries(id, { sets, sessions, exMap, bw });
      const last = pts[pts.length - 1];
      const withE = pts.filter((p) => p.e1rm != null);
      const inRange = withE.filter((p) => p.date >= from);
      const current = withE.length ? withE[withE.length - 1].e1rm : null;
      const before = withE.filter((p) => p.date < from);
      const base = before.length ? before[before.length - 1].e1rm : inRange[0]?.e1rm ?? null;
      return {
        exerciseId: id,
        lastDate: last?.date,
        sessions: pts.length,
        current,
        delta: current != null && base != null && inRange.length ? current - base : null,
        spark: inRange.map((p) => p.e1rm),
      };
    })
    .sort((a, b) => (a.lastDate < b.lastDate ? 1 : -1));
}

/** Datos del panel de inicio. Neutro: cuenta lo hecho, nunca lo que "falta". */
export function homeSummary({ sets, sessions, exMap, bw, end = today() }) {
  const done = sessions.filter((s) => s.status === 'done' || sets.some((x) => x.sessionId === s.id && x.done));
  const wk = weekStart(end);
  const activity = dailyActivity({ sets, sessions, exMap, bw });
  let weekSets = 0, weekVolume = 0;
  const weekSessions = done.filter((s) => s.date >= wk && s.date <= end).length;
  for (const [d, a] of activity) if (d >= wk && d <= end) { weekSets += a.sets; weekVolume += a.volume; }
  const from28 = addDays(end, -27);
  const sessions28 = done.filter((s) => s.date >= from28 && s.date <= end).length;
  // Volumen semanal de las últimas 12 semanas (null = semana sin datos → hueco).
  const weekly = [];
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(wk, -7 * i);
    let v = 0, any = false;
    for (let j = 0; j < 7; j++) {
      const a = activity.get(addDays(ws, j));
      if (a) { v += a.volume; any = true; }
    }
    weekly.push(any ? v : null);
  }
  return { weekSessions, weekSets, weekVolume, sessions28, weekly };
}
