import { describe, test, assert } from './runner.js';
import { toDateKey, addDays, daysBetween, isValidDateKey, parseNum, fmtKg, roundTo, durationText } from '../js/util.js';

describe('util: fechas y números', () => {
  test('duraciones legibles', () => {
    assert.equal(durationText(1), '1 día');
    assert.equal(durationText(10), '10 días');
    assert.equal(durationText(49), '7 semanas');
    assert.equal(durationText(150), '5 meses');
  });
  test('toDateKey usa la fecha local', () => {
    assert.equal(toDateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  });
  test('addDays cruza meses, años y bisiestos', () => {
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  });
  test('daysBetween no se rompe con cambio de horario', () => {
    assert.equal(daysBetween('2026-03-01', '2026-04-01'), 31);
    assert.equal(daysBetween('2026-12-08', '2026-12-01'), -7);
  });
  test('isValidDateKey', () => {
    assert.ok(isValidDateKey('2026-02-28'));
    assert.ok(!isValidDateKey('2026-02-30'));
    assert.ok(!isValidDateKey('8/12/2026'));
    assert.ok(!isValidDateKey(null));
  });
  test('parseNum acepta coma y punto', () => {
    assert.equal(parseNum('42,5'), 42.5);
    assert.equal(parseNum(' 40.25 '), 40.25);
    assert.equal(parseNum(''), null);
    assert.equal(parseNum('abc'), null);
    assert.equal(parseNum(7), 7);
  });
  test('fmtKg usa coma decimal y saca ceros', () => {
    assert.equal(fmtKg(42.5), '42,5');
    assert.equal(fmtKg(40), '40');
    assert.equal(fmtKg(1.25), '1,25');
  });
  test('roundTo evita errores de coma flotante', () => {
    assert.equal(roundTo(0.1 + 0.2, 0.05), 0.3);
    assert.equal(roundTo(40 + 2.5 * 3, 0.05), 47.5);
  });
});
