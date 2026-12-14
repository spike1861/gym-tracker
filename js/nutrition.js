// Nutrición (puro, testeado): macros, totales por día, balance semanal y mantenimiento estimado.
import { addDays, daysBetween } from './util.js';
import { weekStart, bodyweightTrend } from './stats.js';
import { linearFit } from './calc.js';
export { linearFit };

export const KCAL_PER_KG = 7700; // aproximación clásica de energía por kg de peso corporal

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const r1 = (n) => Math.round(n * 10) / 10;

/** Calorías a partir de macros (4 / 4 / 9). */
export function kcalFromMacros({ protein, fat, carbs }) {
  return Math.round(4 * (num(protein) || 0) + 4 * (num(carbs) || 0) + 9 * (num(fat) || 0));
}

/**
 * Normaliza lo que cargó el usuario: si faltan las calorías y hay macros, las calcula.
 * Devuelve { kcal, protein, fat, carbs, kcalEstimated } con números o null.
 */
export function normalizeMacros(m) {
  const protein = num(m.protein), fat = num(m.fat), carbs = num(m.carbs);
  let kcal = num(m.kcal);
  let kcalEstimated = false;
  if (kcal == null && (protein != null || fat != null || carbs != null)) {
    kcal = kcalFromMacros({ protein, fat, carbs });
    kcalEstimated = true;
  }
  return { kcal: kcal == null ? null : Math.round(kcal), protein: protein == null ? null : r1(protein), fat: fat == null ? null : r1(fat), carbs: carbs == null ? null : r1(carbs), kcalEstimated };
}

/** Macros de una comida frecuente multiplicadas por la cantidad de porciones. */
export function scaleFood(food, qty = 1) {
  const s = (v) => (v == null ? null : r1(v * qty));
  return { kcal: food.kcal == null ? null : Math.round(food.kcal * qty), protein: s(food.protein), fat: s(food.fat), carbs: s(food.carbs) };
}

/** Momento del día sugerido según la hora. */
export function slotForTime(hhmm) {
  const h = Number(String(hhmm).slice(0, 2));
  if (h >= 5 && h < 11) return 'desayuno';
  if (h >= 11 && h < 15) return 'almuerzo';
  if (h >= 15 && h < 19) return 'merienda';
  if (h >= 19 || h < 2) return 'cena';
  return 'snack';
}

export function sumMacros(meals) {
  const t = { kcal: 0, protein: 0, fat: 0, carbs: 0, count: meals.length };
  for (const m of meals) for (const k of ['kcal', 'protein', 'fat', 'carbs']) t[k] += num(m[k]) || 0;
  t.protein = r1(t.protein); t.fat = r1(t.fat); t.carbs = r1(t.carbs); t.kcal = Math.round(t.kcal);
  return t;
}

/** Totales por día, solo para días con algo registrado (un día sin registros es un hueco). */
export function dailyNutrition(meals, from = '0000-00-00', to = '9999-99-99') {
  const byDay = new Map();
  for (const m of meals) {
    if (!m.date || m.date < from || m.date > to) continue;
    if (!byDay.has(m.date)) byDay.set(m.date, []);
    byDay.get(m.date).push(m);
  }
  const out = new Map();
  for (const d of [...byDay.keys()].sort()) out.set(d, sumMacros(byDay.get(d)));
  return out;
}

/** Valor de la tendencia de peso en una fecha, interpolando entre pesajes cercanos (≤ maxDist días). */
export function trendAt(trend, date, maxDist = 10) {
  let before = null, after = null;
  for (const p of trend) {
    if (p.date <= date) before = p;
    if (p.date >= date) { after = p; break; }
  }
  if (before && after && after.restart && after !== before) return null; // hay un corte en el medio
  if (before && after) {
    if (before.date === after.date) return before.trend;
    const span = daysBetween(before.date, after.date);
    if (daysBetween(before.date, date) > maxDist && daysBetween(date, after.date) > maxDist) return null;
    return before.trend + ((after.trend - before.trend) * daysBetween(before.date, date)) / span;
  }
  const only = before || after;
  if (only && Math.abs(daysBetween(only.date, date)) <= Math.min(3, maxDist)) return only.trend;
  return null;
}

/**
 * Semanas con promedio de calorías y de proteína (sobre días registrados) y cambio de la tendencia de peso.
 * Sirve para la tabla y la gráfica "Calorías y peso".
 */
export function weeklyEnergy({ meals, bodyweight, from, to }) {
  const daily = dailyNutrition(meals, from, to);
  const trend = bodyweightTrend(bodyweight);
  const weeks = [];
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = daily.get(addDays(w, i));
      if (d && d.kcal > 0) days.push(d);
    }
    const start = trendAt(trend, w);
    const end = trendAt(trend, addDays(w, 7));
    weeks.push({
      week: w,
      days: days.length,
      avgKcal: days.length ? days.reduce((a, d) => a + d.kcal, 0) / days.length : null,
      avgProtein: days.length ? days.reduce((a, d) => a + d.protein, 0) / days.length : null,
      deltaKg: start != null && end != null ? end - start : null,
    });
  }
  return weeks;
}

/**
 * Mantenimiento estimado en la ventana [from, to]:
 *   calorías promedio (días registrados) − pendiente del peso (kg/día, regresión de todos los pesajes) × 7700.
 * Usa todos los pesajes en vez de semana a semana porque con pesajes esporádicos el ruido (agua, sal) domina.
 * Devuelve { kcal, range: [lo, hi], confidence: 'none'|'low'|'medium'|'high', reason, days, weighIns, spanDays, kgPerWeek, avgKcal }.
 */
export function estimateMaintenance({ meals, bodyweight, from, to }) {
  const daily = [...dailyNutrition(meals, from, to).values()].filter((d) => d.kcal > 0);
  const weighIns = bodyweight.filter((b) => b.date >= from && b.date <= to && typeof b.kg === 'number');
  const days = daily.length;
  const dates = weighIns.map((b) => b.date).sort();
  const spanDays = dates.length ? daysBetween(dates[0], dates[dates.length - 1]) : 0;
  const base = { kcal: null, range: null, confidence: 'none', days, weighIns: weighIns.length, spanDays, kgPerWeek: null, avgKcal: null };
  if (days < 10) return { ...base, reason: 'pocas-comidas' };
  if (weighIns.length < 3 || spanDays < 14) return { ...base, reason: 'pocos-pesajes' };

  const fit = linearFit(weighIns.map((b) => daysBetween(from, b.date)), weighIns.map((b) => b.kg));
  if (!fit) return { ...base, reason: 'pocos-pesajes' };
  const kcals = daily.map((d) => d.kcal);
  const avgKcal = kcals.reduce((a, b) => a + b, 0) / days;
  const sd = Math.sqrt(kcals.reduce((a, k) => a + (k - avgKcal) ** 2, 0) / Math.max(1, days - 1));
  const kcal = avgKcal - fit.slope * KCAL_PER_KG;
  const half = Math.sqrt((fit.se * KCAL_PER_KG) ** 2 + (sd / Math.sqrt(days)) ** 2);
  const r10 = (n) => Math.round(n / 10) * 10;
  let confidence = 'medium';
  if (spanDays < 28 || days < 20 || weighIns.length < 5 || half > 300) confidence = 'low';
  else if (spanDays >= 42 && days >= 30 && weighIns.length >= 8 && half <= 150) confidence = 'high';
  return {
    ...base,
    kcal: r10(kcal),
    range: [r10(kcal - half), r10(kcal + half)],
    confidence,
    reason: null,
    kgPerWeek: fit.slope * 7,
    avgKcal,
  };
}

/** Frecuentes ordenadas: más usadas recientemente primero, después por orden manual. */
/** Nombre normalizado para comparar comidas (sin tildes, mayúsculas ni signos). */
export function normName(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
}

const mealMoment = (m) => {
  const d = new Date(`${m.date}T${m.time || '12:00'}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * Frecuentes con su "última vez" real: la más nueva entre el último toque y la última comida registrada
 * de esa frecuente (por id o por el mismo nombre, por ejemplo cargada con palabras).
 */
export function rankFoods(foods, meals) {
  const last = new Map();
  const byName = new Map(foods.map((f) => [normName(f.name), f.id]));
  for (const m of meals) {
    const id = m.foodId || byName.get(normName(m.name));
    if (!id) continue;
    const t = mealMoment(m);
    if (t && (!last.has(id) || t > last.get(id))) last.set(id, t);
  }
  return foods.map((f) => {
    const t = last.get(f.id);
    return t && (!f.lastUsedAt || t > f.lastUsedAt) ? { ...f, lastUsedAt: t } : f;
  });
}

/**
 * Comidas que repetiste (en al menos `minDays` días distintos de los últimos `days`) y que no son frecuentes.
 * Toman los valores de la última vez. Se muestran como sugeridas; al usarlas se guardan como frecuentes.
 */
export function learnedFoods({ meals, foods, today, days = 60, minDays = 2, hidden = [] }) {
  const from = addDays(today, -days);
  const known = new Set(foods.flatMap((f) => [f.name, ...(f.aliases || [])]).map(normName));
  const hide = new Set(hidden);
  const groups = new Map();
  for (const m of meals) {
    if (m.foodId || m.date < from || m.date > today || m.kcal == null) continue;
    const key = normName(m.name);
    if (!key || known.has(key) || hide.has(key)) continue;
    const g = groups.get(key) || { key, dates: new Set(), last: null };
    g.dates.add(m.date);
    if (!g.last || mealMoment(m) > mealMoment(g.last)) g.last = m;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.dates.size >= minDays)
    .map(({ key, dates, last }) => ({
      id: 'learn:' + key,
      key,
      learned: true,
      name: last.name.charAt(0).toUpperCase() + last.name.slice(1),
      portion: String(last.note || '').slice(0, 60),
      kcal: last.kcal, protein: last.protein, fat: last.fat, carbs: last.carbs,
      times: dates.size,
      lastUsedAt: mealMoment(last),
    }));
}

export function sortFoods(foods) {
  return [...foods].sort((a, b) => {
    const ua = a.lastUsedAt || '', ub = b.lastUsedAt || '';
    if (ua !== ub) return ua < ub ? 1 : -1;
    return (a.order ?? 0) - (b.order ?? 0);
  });
}

/**
 * Puntos para graficar un valor (kcal o protein): por día, o promedio semanal (sobre días registrados)
 * si el rango supera `weeklyAfterDays`. Días/semanas sin registros no generan punto.
 */
export function nutritionSeries(daily, key, from, to, weeklyAfterDays = 120) {
  const days = [...daily.entries()].filter(([d, t]) => d >= from && d <= to && t.count > 0 && t[key] > 0);
  if (daysBetween(from, to) <= weeklyAfterDays) return { weekly: false, points: days.map(([date, t]) => ({ date, value: t[key], days: 1 })) };
  const byWeek = new Map();
  for (const [d, t] of days) {
    const w = weekStart(d);
    if (!byWeek.has(w)) byWeek.set(w, []);
    byWeek.get(w).push(t[key]);
  }
  return {
    weekly: true,
    points: [...byWeek.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([w, vals]) => ({ date: w, value: vals.reduce((a, b) => a + b, 0) / vals.length, days: vals.length })),
  };
}
