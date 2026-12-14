// Proyección del 1RM estimado y vuelta después de pausas (puro, testeado).
//
// Modelo: e1RM = a + b · ln(1 + t / s), con t = días desde el inicio del bloque actual.
// Es una curva que sube rápido al principio y se va aplanando (saturante), ajustada con las fechas reales,
// así que sesiones irregulares no la deforman. La escala s se elige entre unos pocos valores
// (la que mejor ajusta); con pocos datos se usa una fija para no sobreajustar.
// Un "bloque" termina cuando pasan más de `gapDays` sin hacer el ejercicio: después de una pausa
// la proyección se arma solo con lo nuevo.
import { daysBetween, addDays } from './util.js';
import { linearFit } from './calc.js';

export const PROJECTION = {
  gapDays: 28, // más que esto sin hacer el ejercicio = pausa (nuevo bloque)
  minSessions: 4,
  minSpanDays: 14,
  horizons: [28, 56], // 4 y 8 semanas
  scales: [7, 14, 30, 60, 120],
  defaultScale: 30,
};

// Cuantiles t de Student al 90% (intervalo central del 80%) según grados de libertad.
const T90 = [[1, 3.078], [2, 1.886], [3, 1.638], [4, 1.533], [5, 1.476], [6, 1.44], [7, 1.415], [8, 1.397], [9, 1.383], [10, 1.372], [12, 1.356], [15, 1.341], [20, 1.325], [30, 1.31], [60, 1.296]];
export function t90(df) {
  if (df < 1) return Infinity;
  for (const [d, t] of T90) if (df <= d) return t;
  return 1.282;
}

/** Divide puntos ordenados por fecha en bloques separados por más de gapDays. */
export function splitBlocks(points, gapDays = PROJECTION.gapDays) {
  const blocks = [];
  let cur = [];
  for (const p of points) {
    if (cur.length && daysBetween(cur[cur.length - 1].date, p.date) > gapDays) {
      blocks.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) blocks.push(cur);
  return blocks;
}

/** Un punto por día (el mejor), en orden. */
function bestPerDay(points) {
  const m = new Map();
  for (const p of points) if (p.e1rm != null && (!m.has(p.date) || p.e1rm > m.get(p.date).e1rm)) m.set(p.date, p);
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Ajusta la curva saturante a [{t, y}]. Devuelve el modelo con su función de predicción e intervalo. */
export function fitSaturating(obs, { scales = PROJECTION.scales, defaultScale = PROJECTION.defaultScale } = {}) {
  const grid = obs.length >= 6 ? scales : [defaultScale];
  let best = null;
  for (const s of grid) {
    const xs = obs.map((o) => Math.log(1 + o.t / s));
    const fit = linearFit(xs, obs.map((o) => o.y));
    if (fit && (!best || fit.sse < best.fit.sse)) best = { s, fit };
  }
  if (!best) return null;
  const { s, fit } = best;
  const tq = t90(fit.n - 2);
  const x = (t) => Math.log(1 + t / s);
  return {
    scale: s,
    slope: fit.slope,
    sigma: fit.sigma,
    n: fit.n,
    predict: (t) => fit.intercept + fit.slope * x(t),
    /** Rango probable (80%) de lo que darías en una sesión en el día t. */
    interval: (t) => {
      const c = fit.intercept + fit.slope * x(t);
      const half = tq * fit.sigma * Math.sqrt(1 + 1 / fit.n + (x(t) - fit.mx) ** 2 / fit.sxx);
      return [c - half, c, c + half];
    },
  };
}

/** Porcentaje del nivel anterior con el que conviene volver, según los días sin hacer el ejercicio. */
export function restartFactor(daysOff) {
  if (daysOff <= 21) return 1;
  if (daysOff <= 42) return 0.95;
  if (daysOff <= 90) return 0.9;
  if (daysOff <= 180) return 0.85;
  return 0.8;
}

/** Redondea al salto de peso del ejercicio más cercano (con saltos grandes, hacia abajo dejaría 10 kg → 5 kg). */
export const roundToStep = (w, step = 2.5) => Math.max(0, Math.round(w / step + 1e-9) * step);

/**
 * Peso sugerido para retomar: cada serie de la última vez × factor, redondeado al salto más cercano.
 * lastSets: [{weight, reps}]. Devuelve null si no hace falta ajustar (pausa corta o sin peso).
 */
export function suggestRestart(lastSets, daysOff, step = 2.5) {
  const f = restartFactor(daysOff);
  const top = Math.max(0, ...lastSets.map((s) => Number(s.weight) || 0));
  if (f >= 1 || top <= 0) return null;
  const sets = lastSets.map((s) => ({ weight: roundToStep((Number(s.weight) || 0) * f, step), reps: s.reps }));
  const newTop = Math.max(...sets.map((s) => s.weight));
  if (newTop >= top || newTop <= 0) return null; // el salto es tan grande que redondeando no cambia
  return { factor: f, daysOff, fromWeight: top, weight: newTop, sets };
}

/**
 * Proyección del 1RM estimado de un ejercicio.
 * points: [{date, e1rm, best}] (de exerciseSeries). today: clave de fecha.
 * status:
 *  - 'none'   sin datos de 1RM
 *  - 'paused' la última vez fue hace más de gapDays: no se proyecta (ver restart en la vista)
 *  - 'few'    pocos datos en el bloque actual (n, spanDays, afterBreak)
 *  - 'ok'     { at: [{days, date, lo, mid, hi}], curve: [{date, lo, mid, hi}], confidence, trend }
 */
export function projectE1rm(points, today, opts = {}) {
  const o = { ...PROJECTION, ...opts };
  const pts = bestPerDay(points);
  if (!pts.length) return { status: 'none' };
  const blocks = splitBlocks(pts, o.gapDays);
  const block = blocks[blocks.length - 1];
  const last = block[block.length - 1];
  const daysSinceLast = daysBetween(last.date, today);
  const base = { daysSinceLast, last, afterBreak: blocks.length > 1, n: block.length, spanDays: daysBetween(block[0].date, last.date) };
  if (daysSinceLast > o.gapDays) return { ...base, status: 'paused' };
  if (block.length < o.minSessions || base.spanDays < o.minSpanDays) return { ...base, status: 'few' };

  const start = block[0].date;
  const model = fitSaturating(block.map((p) => ({ t: daysBetween(start, p.date), y: p.e1rm })), o);
  if (!model) return { ...base, status: 'few' };
  const tToday = daysBetween(start, today);
  const at = o.horizons.map((h) => {
    const [lo, mid, hi] = model.interval(tToday + h);
    return { days: h, date: addDays(today, h), lo, mid, hi };
  });
  // Curva para la banda: desde la última sesión hasta el horizonte más lejano.
  const curve = [];
  const tEnd = tToday + o.horizons[o.horizons.length - 1];
  const tLast = daysBetween(start, last.date);
  const step = Math.max(1, Math.round((tEnd - tLast) / 24));
  for (let t = tLast; t < tEnd; t += step) {
    const [lo, mid, hi] = model.interval(t);
    curve.push({ date: addDays(start, t), lo, mid, hi });
  }
  const [lo, mid, hi] = model.interval(tEnd);
  curve.push({ date: addDays(start, tEnd), lo, mid, hi });

  const far = at[at.length - 1];
  const rel = (far.hi - far.lo) / 2 / far.mid;
  let confidence = rel <= 0.05 ? 'high' : rel <= 0.1 ? 'medium' : 'low';
  if (block.length < 6 && confidence === 'high') confidence = 'medium';
  if (block.length < 5) confidence = 'low';
  const gain = far.mid - model.predict(tToday);
  const trend = gain > 0.01 * far.mid ? 'up' : gain < -0.01 * far.mid ? 'down' : 'flat';
  return { ...base, status: 'ok', at, curve, confidence, trend, model: { scale: model.scale, sigma: model.sigma } };
}
