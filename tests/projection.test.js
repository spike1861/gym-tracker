import { describe, test, assert } from './runner.js';
import { projectE1rm, fitSaturating, splitBlocks, restartFactor, suggestRestart, roundToStep, t90 } from '../js/projection.js';
import { linearFit } from '../js/calc.js';
import { addDays } from '../js/util.js';

// Progreso "real": sube rápido y se aplana (curva saturante conocida), con ruido determinístico.
const TRUE = (t) => 60 + 8 * Math.log(1 + t / 30);
const NOISE = [0.8, -0.6, 0.3, -0.9, 0.5, -0.2, 0.7, -0.4, 0.1, -0.7, 0.6, -0.3];
function series(start, days, every = 3, f = TRUE) {
  const out = [];
  for (let t = 0, i = 0; t <= days; t += every, i++) out.push({ date: addDays(start, t), e1rm: f(t) + NOISE[i % NOISE.length] });
  return out;
}

describe('proyección: piezas', () => {
  test('regresión lineal exacta en una recta', () => {
    const f = linearFit([0, 1, 2, 3], [1, 3, 5, 7]);
    assert.close(f.slope, 2, 1e-12);
    assert.close(f.sigma, 0, 1e-12);
  });
  test('cuantil t: más ancho con pocos datos', () => {
    assert.ok(t90(2) > t90(10));
    assert.close(t90(1000), 1.282, 1e-9);
  });
  test('bloques: una pausa de más de 4 semanas separa', () => {
    const b = splitBlocks([{ date: '2026-01-01' }, { date: '2026-01-20' }, { date: '2026-03-01' }, { date: '2026-03-05' }]);
    assert.deepEqual(b.map((x) => x.length), [2, 2]);
  });
  test('la curva recupera un progreso saturante conocido', () => {
    const m = fitSaturating(series('2026-01-05', 90).map((p, i) => ({ t: i * 3, y: p.e1rm })));
    assert.ok(Math.abs(m.predict(150) - TRUE(150)) < 2, 'predice ' + m.predict(150));
    const [lo, mid, hi] = m.interval(150);
    assert.ok(lo < mid && mid < hi);
    assert.ok(m.interval(200)[2] - m.interval(200)[0] > hi - lo, 'el rango se abre más lejos en el tiempo');
  });
});

describe('proyección del 1RM', () => {
  const today = '2026-04-10';
  test('con datos suficientes: rango a 4 y 8 semanas que contiene el valor real', () => {
    const pts = series(addDays(today, -90), 90);
    const p = projectE1rm(pts, today);
    assert.equal(p.status, 'ok');
    assert.deepEqual(p.at.map((a) => a.days), [28, 56]);
    for (const a of p.at) {
      const real = TRUE(90 + a.days);
      assert.ok(a.lo <= real && real <= a.hi, `${a.days} días: ${a.lo.toFixed(1)}–${a.hi.toFixed(1)} vs ${real.toFixed(1)}`);
    }
    assert.ok(p.at[1].hi - p.at[1].lo > p.at[0].hi - p.at[0].lo, 'a 8 semanas hay más incertidumbre');
    assert.equal(p.trend, 'up');
    assert.ok(['medium', 'high'].includes(p.confidence), p.confidence);
    assert.equal(p.curve[p.curve.length - 1].date, addDays(today, 56));
  });
  test('saturante: no proyecta en línea recta (8 semanas suma menos que el doble de 4)', () => {
    const p = projectE1rm(series(addDays(today, -90), 90), today);
    const now = p.curve[0].mid;
    assert.ok(p.at[1].mid - now < 2 * (p.at[0].mid - now));
  });
  test('pocos datos: lo dice en vez de inventar', () => {
    const p = projectE1rm(series(addDays(today, -6), 6), today);
    assert.equal(p.status, 'few');
    assert.equal(p.n, 3);
  });
  test('4 sesiones con mucho ruido: confianza baja', () => {
    const pts = [0, 5, 10, 16].map((t, i) => ({ date: addDays(today, -16 + t), e1rm: 60 + [0, 4, -3, 5][i] }));
    const p = projectE1rm(pts, today);
    assert.equal(p.status, 'ok');
    assert.equal(p.confidence, 'low');
  });
  test('en pausa (más de 4 semanas sin hacerlo): no proyecta', () => {
    const p = projectE1rm(series('2026-01-01', 60), today);
    assert.equal(p.status, 'paused');
    assert.ok(p.daysSinceLast > 28);
  });
  test('después de una pausa usa solo lo nuevo', () => {
    const old = series('2025-10-01', 60, 3, () => 90); // nivel viejo alto
    const fresh = series(addDays(today, -30), 30, 3, (t) => 70 + t * 0.1);
    const p = projectE1rm([...old, ...fresh], today);
    assert.equal(p.status, 'ok');
    assert.ok(p.afterBreak);
    assert.ok(p.at[0].mid < 80, 'no se mezcla con el nivel de antes: ' + p.at[0].mid);
  });
  test('sin 1RM (peso corporal sin pesajes): none', () => {
    assert.equal(projectE1rm([{ date: today, e1rm: null }], today).status, 'none');
  });
});

describe('vuelta después de una pausa', () => {
  test('factor según el tiempo sin entrenar', () => {
    assert.equal(restartFactor(14), 1);
    assert.equal(restartFactor(35), 0.95);
    assert.equal(restartFactor(60), 0.9);
    assert.equal(restartFactor(120), 0.85);
    assert.equal(restartFactor(400), 0.8);
  });
  test('redondea al salto del ejercicio más cercano', () => {
    assert.equal(roundToStep(60.75, 2.5), 60);
    assert.equal(roundToStep(63, 2.5), 62.5);
    assert.equal(roundToStep(9, 5), 10);
    assert.equal(roundToStep(13.6, 1), 14);
  });
  test('sugiere cada serie × factor', () => {
    const r = suggestRestart([{ weight: 67.5, reps: 8 }, { weight: 67.5, reps: 8 }, { weight: 70, reps: 6 }], 60, 2.5);
    assert.equal(r.factor, 0.9);
    assert.equal(r.fromWeight, 70);
    assert.equal(r.weight, 62.5);
    assert.deepEqual(r.sets.map((s) => s.weight), [60, 60, 62.5]);
    assert.deepEqual(r.sets.map((s) => s.reps), [8, 8, 6]);
  });
  test('pausa corta, sin peso o salto que no cambia nada: no sugiere', () => {
    assert.equal(suggestRestart([{ weight: 60, reps: 8 }], 10), null);
    assert.equal(suggestRestart([{ weight: 0, reps: 8 }], 90), null);
    assert.equal(suggestRestart([{ weight: 5, reps: 8 }], 30, 5), null);
    assert.equal(suggestRestart([{ weight: 10, reps: 8 }], 60, 5), null, '10 × 0,9 = 9 → 10: no cambia');
  });
});
