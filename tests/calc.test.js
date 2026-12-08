import { describe, test, assert } from './runner.js';
import {
  e1rm, effectiveLoad, setVolume, setE1rm, makeBodyweightLookup, lastPerformance, prefillSets,
  summarizeSets, sessionStats, suggestNextTemplate, indexByExercise, lastFromIndex,
} from '../js/calc.js';

const W = { id: 'ex-a', kind: 'weight' };
const BW = { id: 'ex-dom', kind: 'bodyweight' };

describe('calc: 1RM y volumen', () => {
  test('1RM Epley: 1 rep = el peso', () => assert.equal(e1rm(100, 1), 100));
  test('1RM Epley: 100 kg × 10 ≈ 133,3', () => assert.close(e1rm(100, 10), 133.333, 0.001));
  test('1RM Epley: 80 kg × 5 ≈ 93,3', () => assert.close(e1rm(80, 5), 93.333, 0.001));
  test('1RM: sin peso o sin reps → null', () => {
    assert.equal(e1rm(0, 5), null);
    assert.equal(e1rm(50, 0), null);
    assert.equal(e1rm(-5, 5), null);
  });
  test('1RM: más de 15 reps no se estima', () => {
    assert.ok(e1rm(40, 15) > 0);
    assert.equal(e1rm(40, 16), null);
  });
  test('carga efectiva con peso', () => {
    assert.equal(effectiveLoad({ weight: 40 }, W, 80), 40);
    assert.equal(effectiveLoad({ weight: 0 }, W, 80), null);
  });
  test('carga efectiva peso corporal = cuerpo + lastre', () => {
    assert.equal(effectiveLoad({ weight: 0 }, BW, 78), 78);
    assert.equal(effectiveLoad({ weight: 10 }, BW, 78), 88);
    assert.equal(effectiveLoad({ weight: 10 }, BW, null), null, 'sin peso corporal no se calcula');
  });
  test('volumen = carga × reps', () => {
    assert.equal(setVolume({ weight: 40, reps: 10 }, W, null), 400);
    assert.equal(setVolume({ weight: 0, reps: 8 }, BW, 75), 600);
    assert.equal(setVolume({ weight: 0, reps: 8 }, W, 75), 0);
  });
  test('1RM de dominadas con lastre usa el peso corporal', () => {
    assert.close(setE1rm({ weight: 10, reps: 5 }, BW, 80), 90 * (1 + 5 / 30), 1e-9);
  });
  test('resumen de sesión cuenta solo series hechas', () => {
    const exMap = new Map([[W.id, W]]);
    const st = sessionStats([
      { exerciseId: 'ex-a', weight: 40, reps: 10, done: true },
      { exerciseId: 'ex-a', weight: 40, reps: 10, done: true },
      { exerciseId: 'ex-a', weight: 40, reps: 10, done: false },
    ], exMap, null);
    assert.deepEqual(st, { sets: 2, exercises: 1, volume: 800 });
  });
});

describe('calc: peso corporal irregular', () => {
  const lookup = makeBodyweightLookup([
    { date: '2026-03-10', time: '08:00', kg: 80 },
    { date: '2026-01-05', time: '08:00', kg: 82 },
    { date: '2026-03-10', time: '20:00', kg: 80.6 },
  ]);
  test('usa el último registro hasta esa fecha', () => {
    assert.equal(lookup('2026-02-20'), 82);
    assert.equal(lookup('2026-06-01'), 80.6);
  });
  test('antes del primer registro usa el primero', () => assert.equal(lookup('2025-12-01'), 82));
  test('sin registros → null', () => assert.equal(makeBodyweightLookup([])('2026-01-01'), null));
});

describe('calc: última vez y precarga', () => {
  const sessions = [
    { id: 's1', date: '2026-11-01', startedAt: '2026-11-01T10:00:00Z' },
    { id: 's2', date: '2026-11-08', startedAt: '2026-11-08T10:00:00Z' },
    { id: 's3', date: '2026-11-15', startedAt: '2026-11-15T10:00:00Z' }, // futura respecto de "cur"
    { id: 'cur', date: '2026-11-10', startedAt: '2026-12-08T10:00:00Z' }, // cargada después, con fecha pasada
  ];
  const sets = [
    { sessionId: 's1', exerciseId: 'ex-a', order: 0, weight: 40, reps: 10, done: true },
    { sessionId: 's2', exerciseId: 'ex-a', order: 1, weight: 42.5, reps: 8, done: true },
    { sessionId: 's2', exerciseId: 'ex-a', order: 0, weight: 42.5, reps: 10, done: true },
    { sessionId: 's2', exerciseId: 'ex-a', order: 2, weight: 50, reps: 10, done: false }, // plan sin hacer
    { sessionId: 's3', exerciseId: 'ex-a', order: 0, weight: 45, reps: 10, done: true },
    { sessionId: 'cur', exerciseId: 'ex-a', order: 0, weight: 99, reps: 1, done: true },
  ];
  test('toma la sesión anterior por fecha, ignora series no hechas y la actual', () => {
    const last = lastPerformance({ exerciseId: 'ex-a', sets, sessions, current: sessions[3] });
    assert.equal(last.session.id, 's2');
    assert.deepEqual(last.sets.map((s) => [s.weight, s.reps]), [[42.5, 10], [42.5, 8]]);
  });
  test('sin sesión actual devuelve la más reciente por fecha (no por cuándo se cargó)', () => {
    assert.equal(lastPerformance({ exerciseId: 'ex-a', sets, sessions }).session.id, 's3');
  });
  test('ejercicio nunca hecho → null', () => {
    assert.equal(lastFromIndex(indexByExercise(sets, sessions), 'ex-x', null), null);
  });
  test('precarga copia la última vez', () => {
    const last = lastPerformance({ exerciseId: 'ex-a', sets, sessions, current: sessions[3] });
    assert.deepEqual(prefillSets(last), [{ weight: 42.5, reps: 10 }, { weight: 42.5, reps: 8 }]);
  });
  test('sin historial usa la plantilla', () => {
    assert.deepEqual(prefillSets(null, { sets: 2, reps: 12 }), [{ weight: 0, reps: 12 }, { weight: 0, reps: 12 }]);
  });
});

describe('calc: textos y rotación', () => {
  test('resumen compacto de series', () => {
    assert.equal(summarizeSets([{ weight: 40, reps: 10 }, { weight: 40, reps: 10 }, { weight: 40, reps: 10 }], W), '3×10 · 40 kg');
    assert.equal(summarizeSets([{ weight: 40, reps: 10 }, { weight: 40, reps: 8 }], W), '10-8 · 40 kg');
    assert.equal(summarizeSets([{ weight: 40, reps: 10 }, { weight: 42.5, reps: 8 }], W), '40 kg×10, 42,5 kg×8');
    assert.equal(summarizeSets([{ weight: 0, reps: 8 }, { weight: 0, reps: 8 }], BW), '2×8 · corporal');
  });
  test('sugiere la siguiente plantilla en la rotación', () => {
    const tpls = [{ id: 'push', order: 0 }, { id: 'pull', order: 1 }, { id: 'legs', order: 2 }];
    assert.equal(suggestNextTemplate([], tpls), 'push');
    assert.equal(suggestNextTemplate([{ templateId: 'pull', date: '2026-12-01' }, { templateId: 'push', date: '2026-11-28' }], tpls), 'legs');
    assert.equal(suggestNextTemplate([{ templateId: 'legs', date: '2026-12-01' }], tpls), 'push');
  });
});
