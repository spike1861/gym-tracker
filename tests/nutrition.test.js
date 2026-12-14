import { describe, test, assert } from './runner.js';
import {
  kcalFromMacros, normalizeMacros, scaleFood, slotForTime, sumMacros, dailyNutrition,
  trendAt, weeklyEnergy, estimateMaintenance, linearFit, sortFoods, nutritionSeries, KCAL_PER_KG,
  learnedFoods, rankFoods,
} from '../js/nutrition.js';
import { addDays } from '../js/util.js';

describe('nutrición: macros', () => {
  test('calorías desde macros 4/4/9', () => {
    assert.equal(kcalFromMacros({ protein: 30, carbs: 50, fat: 10 }), 410);
    assert.equal(kcalFromMacros({ protein: 25 }), 100);
  });
  test('si faltan las calorías se calculan y se marca como estimado', () => {
    const m = normalizeMacros({ protein: 30, carbs: 50, fat: 10 });
    assert.equal(m.kcal, 410);
    assert.ok(m.kcalEstimated);
  });
  test('si vienen las calorías se respetan', () => {
    const m = normalizeMacros({ kcal: 500, protein: 30 });
    assert.equal(m.kcal, 500);
    assert.ok(!m.kcalEstimated);
    assert.equal(m.fat, null, 'lo que no se cargó queda vacío, no en cero');
  });
  test('ignora valores negativos o inválidos', () => {
    const m = normalizeMacros({ kcal: -5, protein: NaN, fat: 'x' });
    assert.deepEqual([m.kcal, m.protein, m.fat], [null, null, null]);
  });
  test('escalar una frecuente por porciones', () => {
    assert.deepEqual(scaleFood({ kcal: 248, protein: 46.5, fat: 5.4, carbs: 0 }, 1.5), { kcal: 372, protein: 69.8, fat: 8.1, carbs: 0 });
    assert.equal(scaleFood({ kcal: 100, protein: null }, 2).protein, null);
  });
  test('momento del día por hora', () => {
    assert.equal(slotForTime('08:30'), 'desayuno');
    assert.equal(slotForTime('13:00'), 'almuerzo');
    assert.equal(slotForTime('17:15'), 'merienda');
    assert.equal(slotForTime('21:40'), 'cena');
    assert.equal(slotForTime('03:00'), 'snack');
  });
  test('suma de un día', () => {
    assert.deepEqual(sumMacros([{ kcal: 400, protein: 30.25, fat: 10, carbs: 40 }, { kcal: 200, protein: 20, fat: null }]), { kcal: 600, protein: 50.3, fat: 10, carbs: 40, count: 2 });
  });
  test('totales diarios solo para días con registros (huecos, no ceros)', () => {
    const d = dailyNutrition([
      { date: '2026-12-01', kcal: 500, protein: 40 },
      { date: '2026-12-01', kcal: 700, protein: 30 },
      { date: '2026-12-03', kcal: 2000, protein: 120 },
    ]);
    assert.deepEqual([...d.keys()], ['2026-12-01', '2026-12-03']);
    assert.equal(d.get('2026-12-01').kcal, 1200);
  });
  test('serie diaria en rangos cortos y promedio semanal en largos', () => {
    const d = dailyNutrition([
      { date: '2026-12-01', protein: 100 }, { date: '2026-12-02', protein: 140 },
      { date: '2026-12-09', protein: 120 },
    ]);
    const short = nutritionSeries(d, 'protein', '2026-11-10', '2026-12-10');
    assert.ok(!short.weekly);
    assert.equal(short.points.length, 3);
    const long = nutritionSeries(d, 'protein', '2026-01-01', '2026-12-10');
    assert.ok(long.weekly);
    assert.deepEqual(long.points.map((p) => [p.date, p.value, p.days]), [['2026-11-30', 120, 2], ['2026-12-07', 120, 1]]);
  });
  test('frecuentes: las usadas hace poco primero', () => {
    const s = sortFoods([{ id: 'a', order: 0 }, { id: 'b', order: 1, lastUsedAt: '2026-12-01' }, { id: 'c', order: 2, lastUsedAt: '2026-12-05' }]);
    assert.deepEqual(s.map((f) => f.id), ['c', 'b', 'a']);
  });
});

describe('nutrición: mantenimiento estimado', () => {
  const trend = [
    { date: '2026-11-02', trend: 80, restart: false },
    { date: '2026-11-09', trend: 79.5, restart: false },
    { date: '2026-12-20', trend: 75, restart: true },
  ];
  test('interpola la tendencia entre pesajes', () => {
    assert.close(trendAt(trend, '2026-11-05'), 80 - 0.5 * 3 / 7, 1e-9);
  });
  test('no inventa peso lejos de los pesajes ni a través de un corte', () => {
    assert.equal(trendAt(trend, '2026-12-01'), null);
    assert.equal(trendAt(trend, '2026-10-01'), null);
  });

  test('regresión lineal: pendiente y error', () => {
    const f = linearFit([0, 1, 2, 3], [10, 12, 14, 16]);
    assert.close(f.slope, 2, 1e-12);
    assert.close(f.intercept, 10, 1e-12);
    assert.close(f.se, 0, 1e-12);
    assert.equal(linearFit([1, 1], [2, 3]), null);
  });

  // 6 semanas comiendo ~2500 kcal y bajando 0,25 kg/semana, pesándose 1–2 veces por semana con ruido de ±0,6 kg.
  // Mantenimiento real = 2500 + 0,25 × 7700 / 7 = 2775.
  const start = '2026-10-05'; // lunes
  const end = addDays(start, 41);
  const meals = [], bodyweight = [];
  const noise = [0.5, -0.6, 0.2, -0.3, 0.6, -0.4, 0.1, -0.5, 0.4, -0.1, 0.3, -0.2];
  let wi = 0;
  for (let d = 0; d < 42; d++) {
    const date = addDays(start, d);
    if (d % 7 !== 6) meals.push({ date, kcal: 2500 + ((d * 37) % 200) - 100, protein: 150 }); // 6 de 7 días, ±100 kcal
    if (d % 4 === 1) bodyweight.push({ date, kg: 80 - (0.25 * d) / 7 + noise[wi++ % noise.length] });
  }

  test('promedio semanal sobre días registrados (no divide por 7)', () => {
    const weeks = weeklyEnergy({ meals, bodyweight, from: start, to: end });
    assert.equal(weeks[0].days, 6);
    assert.ok(Math.abs(weeks[0].avgKcal - 2500) < 100);
  });
  test('mantenimiento ≈ calorías + déficit implícito, aunque los pesajes tengan ruido', () => {
    const m = estimateMaintenance({ meals, bodyweight, from: start, to: end });
    assert.ok(Math.abs(m.kcal - (2500 + (0.25 * KCAL_PER_KG) / 7)) <= 150, 'obtuve ' + m.kcal);
    assert.ok(m.range[0] <= m.kcal && m.kcal <= m.range[1]);
    assert.ok(['medium', 'high'].includes(m.confidence), m.confidence);
  });
  test('con pocos días de comidas no estima', () => {
    const m = estimateMaintenance({ meals: meals.slice(0, 5), bodyweight, from: start, to: end });
    assert.equal(m.kcal, null);
    assert.equal(m.reason, 'pocas-comidas');
  });
  test('con pesajes que cubren menos de 2 semanas no estima', () => {
    const m = estimateMaintenance({ meals, bodyweight: bodyweight.slice(0, 3), from: start, to: end });
    assert.equal(m.kcal, null);
    assert.equal(m.reason, 'pocos-pesajes');
  });
  test('con 3 semanas de datos la confianza es baja', () => {
    const to3 = addDays(start, 20);
    const m = estimateMaintenance({ meals, bodyweight, from: start, to: to3 });
    assert.equal(m.confidence, 'low');
  });
});

describe('Frecuentes que aprenden de lo que comés', () => {
  const foods = [{ id: 'food-huevos', name: 'Huevos revueltos', kcal: 200, lastUsedAt: '2026-11-01T10:00:00.000Z', aliases: [] },
    { id: 'food-yogur', name: 'Yogur', kcal: 150, lastUsedAt: null, aliases: ['yoghurt'] }];
  const meal = (date, name, extra = {}) => ({ date, time: '13:00', name, kcal: 500, protein: 30, fat: 20, carbs: 50, foodId: null, note: '', ...extra });
  test('sugiere lo que repetiste en 2 días distintos, con los valores de la última vez', () => {
    const meals = [
      meal('2026-12-01', 'Milanesa con puré', { kcal: 700 }),
      meal('2026-12-08', 'milanesa con pure', { kcal: 780, note: '1 milanesa grande' }),
      meal('2026-12-08', 'Pizza'),
      meal('2026-12-05', 'Yoghurt'), meal('2026-12-06', 'yoghurt'), // ya es frecuente (alias)
      meal('2026-09-01', 'Guiso'), meal('2026-09-02', 'Guiso'), // fuera de los 60 días
    ];
    const l = learnedFoods({ meals, foods, today: '2026-12-10' });
    assert.equal(l.length, 1);
    assert.equal(l[0].name, 'Milanesa con pure');
    assert.equal(l[0].kcal, 780);
    assert.equal(l[0].portion, '1 milanesa grande');
    assert.equal(l[0].times, 2);
    assert.ok(l[0].learned);
  });
  test('el mismo día dos veces no alcanza; las ocultas no aparecen', () => {
    const meals = [meal('2026-12-08', 'Mate cocido'), meal('2026-12-08', 'Mate cocido'), meal('2026-12-01', 'Tostadas'), meal('2026-12-02', 'Tostadas')];
    const l = learnedFoods({ meals, foods, today: '2026-12-10', hidden: ['tostadas'] });
    assert.equal(l.length, 0);
  });
  test('la "última vez" de una frecuente sale también de las comidas cargadas con palabras', () => {
    const r = rankFoods(foods, [meal('2026-12-09', 'yogur'), meal('2026-12-01', 'Otra', { foodId: 'food-huevos' })]);
    const y = r.find((f) => f.id === 'food-yogur');
    const h = r.find((f) => f.id === 'food-huevos');
    assert.ok(y.lastUsedAt > '2026-12-08');
    assert.ok(h.lastUsedAt > '2026-11-30');
    assert.equal(sortFoods(r)[0].id, 'food-yogur');
  });
});
