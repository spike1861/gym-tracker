import { describe, test, assert } from './runner.js';
import {
  rangeStart, weekStart, exerciseSeries, withGaps, weeklyMuscleVolume, bodyweightTrend,
  personalRecords, exerciseSummaries, homeSummary, bucketOf, MUSCLE_BUCKETS,
} from '../js/stats.js';

const exMap = new Map([
  ['bench', { id: 'bench', kind: 'weight', muscle: 'pecho' }],
  ['row', { id: 'row', kind: 'weight', muscle: 'espalda' }],
  ['dips', { id: 'dips', kind: 'bodyweight', muscle: 'triceps' }],
  ['calf', { id: 'calf', kind: 'weight', muscle: 'gemelos' }],
]);
const S = (id, date) => ({ id, date, name: 'Push', status: 'done', startedAt: date + 'T10:00:00Z' });
const set = (sessionId, exerciseId, weight, reps, order = 0, done = true) => ({ id: sessionId + exerciseId + order, sessionId, exerciseId, weight, reps, order, done });

const sessions = [S('a', '2026-10-05'), S('b', '2026-10-12'), S('c', '2026-12-01'), S('d', '2026-12-07')];
const sets = [
  set('a', 'bench', 60, 10, 0), set('a', 'bench', 60, 8, 1),
  set('b', 'bench', 62.5, 8, 0), set('b', 'row', 50, 10, 0),
  set('c', 'bench', 60, 10, 0), set('c', 'bench', 80, 20, 1), // 20 reps: no estima 1RM
  set('d', 'bench', 65, 8, 0), set('d', 'dips', 0, 10, 0), set('d', 'calf', 40, 15, 0), set('d', 'bench', 99, 1, 1, false),
];
const bw = () => 80;

describe('stats: rangos y semanas', () => {
  test('rangeStart por días, incluyendo hoy', () => {
    assert.equal(rangeStart('4s', '2026-12-08'), '2026-11-11');
    assert.equal(rangeStart('3m', '2026-12-08'), '2026-09-09');
  });
  test('"Todo" arranca en el primer dato', () => {
    assert.equal(rangeStart('todo', '2026-12-08', '2025-03-01'), '2025-03-01');
    assert.equal(rangeStart('todo', '2026-12-08', null), '2026-11-11');
  });
  test('weekStart devuelve el lunes', () => {
    assert.equal(weekStart('2026-12-08'), '2026-12-07'); // martes → lunes
    assert.equal(weekStart('2026-12-13'), '2026-12-07'); // domingo → lunes anterior
    assert.equal(weekStart('2026-12-07'), '2026-12-07');
  });
  test('8 grupos como máximo, con "Otros" para el resto', () => {
    assert.equal(MUSCLE_BUCKETS.length, 8);
    assert.equal(bucketOf('gluteos'), 'posterior');
    assert.equal(bucketOf('core'), 'otros');
    assert.equal(bucketOf(undefined), 'otros');
  });
});

describe('stats: serie por ejercicio', () => {
  const pts = exerciseSeries('bench', { sets, sessions, exMap, bw });
  test('un punto por sesión, ordenado por fecha', () => {
    assert.deepEqual(pts.map((p) => p.date), ['2026-10-05', '2026-10-12', '2026-12-01', '2026-12-07']);
  });
  test('1RM = mejor serie de la sesión, máximo peso y volumen solo de series hechas', () => {
    assert.close(pts[0].e1rm, 60 * (1 + 10 / 30), 1e-9);
    assert.deepEqual(pts[0].best, { weight: 60, reps: 10 });
    assert.equal(pts[0].volume, 60 * 10 + 60 * 8);
    assert.equal(pts[3].maxWeight, 65, 'la serie no hecha de 99 kg no cuenta');
  });
  test('series de más de 15 reps no estiman 1RM pero suman volumen y peso máximo', () => {
    assert.close(pts[2].e1rm, 80, 1e-9); // 60×10 = 80
    assert.equal(pts[2].maxWeight, 80);
    assert.equal(pts[2].volume, 600 + 1600);
  });
  test('peso corporal: carga = cuerpo + lastre', () => {
    const d = exerciseSeries('dips', { sets, sessions, exMap, bw });
    assert.close(d[0].e1rm, 80 * (1 + 10 / 30), 1e-9);
    const sinPeso = exerciseSeries('dips', { sets, sessions, exMap, bw: () => null });
    assert.equal(sinPeso[0].e1rm, null);
    assert.equal(sinPeso[0].maxReps, 10);
  });
  test('withGaps corta la línea en huecos largos (no inventa ceros)', () => {
    const g = withGaps(pts, (p) => p.e1rm, 28);
    assert.equal(g.length, 5);
    assert.deepEqual(g[2], ['2026-10-13', null]);
    assert.ok(g.every(([, v]) => v !== 0));
  });
});

describe('stats: volumen semanal y actividad', () => {
  test('agrupa por semana y grupo; semanas vacías quedan en cero sin datos', () => {
    const r = weeklyMuscleVolume({ sets, sessions, exMap, bw, from: '2026-11-30', to: '2026-12-08' });
    assert.deepEqual(r.weeks, ['2026-11-30', '2026-12-07']);
    assert.equal(r.volume.pecho[0], 600 + 1600);
    assert.equal(r.volume.pecho[1], 65 * 8);
    assert.equal(r.volume.triceps[1], 800, 'fondos con peso corporal');
    assert.equal(r.volume.otros[1], 600);
    assert.equal(r.count.pecho[0], 2);
  });
  test('panel de inicio: semana actual, últimas 4 semanas y huecos', () => {
    const h = homeSummary({ sets, sessions, exMap, bw, end: '2026-12-08' });
    assert.equal(h.weekSessions, 1);
    assert.equal(h.weekSets, 3);
    assert.equal(h.sessions28, 2);
    assert.equal(h.weekly.length, 12);
    assert.equal(h.weekly[9], null, 'semana sin entrenar = hueco');
    assert.equal(h.weekly[10], 2200, 'semana del 30 nov');
    assert.ok(h.weekly[11] > 0);
  });
});

describe('stats: peso corporal irregular', () => {
  const entries = [
    { date: '2026-01-01', kg: 80 }, { date: '2026-01-08', kg: 79 }, { date: '2026-01-09', kg: 81 },
    { date: '2026-04-01', kg: 76 }, // después de 82 días: reinicia
  ];
  const t = bodyweightTrend(entries, { halfLifeDays: 7, breakAfterDays: 30 });
  test('el primer punto es el propio peso', () => assert.equal(t[0].trend, 80));
  test('a 7 días (una vida media) se mueve la mitad', () => assert.close(t[1].trend, 79.5, 1e-9));
  test('un pesaje al día siguiente pesa poco', () => assert.ok(t[2].trend > 79.5 && t[2].trend < 80.5));
  test('después de un hueco largo reinicia (no arrastra datos viejos)', () => {
    assert.equal(t[3].trend, 76);
    assert.ok(t[3].restart);
  });
});

describe('stats: récords', () => {
  test('la primera vez no es récord; después, cada nuevo máximo de 1RM sí', () => {
    const prs = personalRecords({ sets, sessions, exMap, bw, exerciseIds: ['bench'] });
    // a: 80 (ref) · b: 62.5×8 = 79.17 (no) · c: 80 (igual, no) · d: 65×8 = 82.33 (sí)
    assert.equal(prs.length, 1);
    assert.equal(prs[0].date, '2026-12-07');
    assert.close(prs[0].prev, 80, 1e-9);
  });
  test('resumen por ejercicio con cambio dentro del rango', () => {
    const sum = exerciseSummaries({ sets, sessions, exMap, bw, from: '2026-11-11' });
    const b = sum.find((x) => x.exerciseId === 'bench');
    assert.close(b.current, 65 * (1 + 8 / 30), 1e-9);
    assert.close(b.delta, 65 * (1 + 8 / 30) - 62.5 * (1 + 8 / 30), 1e-9, 'compara contra el último valor antes del rango');
    assert.equal(b.spark.length, 2);
    const r = sum.find((x) => x.exerciseId === 'row');
    assert.equal(r.delta, null, 'sin datos en el rango no hay cambio');
  });
});
