import { describe, test, assert } from './runner.js';
import { validateBackup, mergeRecords, csvEscape, toCSV, setsCSV, mealsCSV } from '../js/backup.js';
import { migrateDump } from '../js/db.js';
import { needsBackupReminder } from '../js/data.js';

const good = () => ({
  app: 'gym-tracker',
  schemaVersion: 1,
  exportedAt: '2026-12-01T10:00:00Z',
  stores: { sessions: [{ id: 's1' }], sets: [{ id: 'a' }, { id: 'b' }], meta: [{ key: 'settings', value: {} }] },
});

describe('backup: validación', () => {
  test('acepta un backup correcto y cuenta registros', () => {
    const r = validateBackup(good(), 1);
    assert.ok(r.ok, r.errors.join());
    assert.deepEqual(r.counts, { sessions: 1, sets: 2, meta: 1 });
  });
  test('rechaza archivos de otra app', () => {
    assert.ok(!validateBackup({ ...good(), app: 'otra' }, 1).ok);
    assert.ok(!validateBackup(null, 1).ok);
    assert.ok(!validateBackup([], 1).ok);
  });
  test('rechaza backups de una versión más nueva', () => {
    const r = validateBackup({ ...good(), schemaVersion: 5 }, 1);
    assert.ok(!r.ok);
    assert.ok(r.errors[0].includes('más nueva'));
  });
  test('detecta registros sin id', () => {
    const b = good();
    b.stores.sets.push({ weight: 3 });
    assert.ok(!validateBackup(b, 1).ok);
  });
});

describe('backup: combinar', () => {
  test('agrega lo nuevo y actualiza solo si es más reciente', () => {
    const existing = [
      { id: 'a', v: 1, updatedAt: '2026-12-01T00:00:00Z' },
      { id: 'b', v: 1, updatedAt: '2026-12-05T00:00:00Z' },
    ];
    const incoming = [
      { id: 'a', v: 2, updatedAt: '2026-12-02T00:00:00Z' }, // más nuevo → entra
      { id: 'b', v: 0, updatedAt: '2026-12-01T00:00:00Z' }, // más viejo → no
      { id: 'c', v: 1 }, // nuevo → entra
    ];
    assert.deepEqual(mergeRecords(existing, incoming).map((r) => r.id + r.v), ['a2', 'c1']);
  });
  test('meta se combina por key', () => {
    const out = mergeRecords([{ key: 'x', updatedAt: '2026-01-01' }], [{ key: 'x', updatedAt: '2026-02-01' }, { key: 'y' }], 'key');
    assert.equal(out.length, 2);
  });
});

describe('backup: migración de backups viejos', () => {
  const migrations = [
    { version: 1 },
    { version: 2, transform: { sets: (r) => ({ ...r, rpe: r.rpe ?? null }) } },
    { version: 3, transform: { sets: (r) => (r.reps === 0 ? null : r) } },
  ];
  test('aplica solo las transformaciones posteriores a la versión del backup', () => {
    const out = migrateDump({ sets: [{ id: 'a', reps: 5 }, { id: 'b', reps: 0 }] }, 1, migrations);
    assert.deepEqual(out.sets, [{ id: 'a', reps: 5, rpe: null }]);
  });
  test('no toca un backup que ya está en la última versión', () => {
    const out = migrateDump({ sets: [{ id: 'b', reps: 0 }] }, 3, migrations);
    assert.equal(out.sets.length, 1);
  });
  test('no modifica el objeto original', () => {
    const src = { sets: [{ id: 'a', reps: 5 }] };
    migrateDump(src, 1, migrations);
    assert.equal(src.sets[0].rpe, undefined);
  });
});

describe('backup: CSV', () => {
  test('escapa comas, comillas y saltos de línea', () => {
    assert.equal(csvEscape('hola'), 'hola');
    assert.equal(csvEscape('a,b'), '"a,b"');
    assert.equal(csvEscape('dijo "ok"'), '"dijo ""ok"""');
    assert.equal(csvEscape('a\nb'), '"a\nb"');
    assert.equal(csvEscape(null), '');
    assert.equal(csvEscape(42.5), '42.5');
  });
  test('toCSV agrega BOM y CRLF', () => {
    assert.equal(toCSV(['a', 'b'], [[1, 'x,y']]), '﻿a,b\r\n1,"x,y"\r\n');
  });
  test('series.csv ordena por fecha, numera series e ignora no hechas', () => {
    const csv = setsCSV({
      sessions: [{ id: 's2', date: '2026-12-02', name: 'Push', exerciseIds: ['e'] }, { id: 's1', date: '2026-12-01', name: 'Push', exerciseIds: ['e'] }],
      sets: [
        { id: '1', sessionId: 's2', exerciseId: 'e', order: 0, weight: 50, reps: 5, done: true },
        { id: '2', sessionId: 's1', exerciseId: 'e', order: 1, weight: 40, reps: 8, done: true },
        { id: '3', sessionId: 's1', exerciseId: 'e', order: 0, weight: 40, reps: 10, done: true },
        { id: '4', sessionId: 's1', exerciseId: 'e', order: 2, weight: 40, reps: 10, done: false },
      ],
      exercises: [{ id: 'e', name: 'Press de banca', muscle: 'pecho', kind: 'weight' }],
      bodyweight: [],
    });
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 4);
    assert.equal(lines[1], '2026-12-01,Push,Press de banca,Pecho,1,40,10,40,400,53.33');
    assert.equal(lines[2].split(',')[4], '2');
    assert.ok(lines[3].startsWith('2026-12-02'));
  });
});

describe('backup: comidas.csv', () => {
  test('ordena por fecha y hora, deja vacío lo que no se cargó y usa punto decimal', () => {
    const csv = mealsCSV([
      { date: '2026-12-02', time: '13:00', slot: 'almuerzo', name: 'Pollo, arroz', kcal: 450, protein: 40.5, carbs: 50, fat: null, qty: 1.5, source: 'manual' },
      { date: '2026-12-01', time: '08:00', slot: 'desayuno', name: 'Huevos', kcal: 144, protein: 12.6, carbs: 0.8, fat: 9.6, qty: null, source: 'manual' },
    ]);
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[1].startsWith('2026-12-01,08:00,Desayuno,Huevos,,144,12.6'));
    assert.equal(lines[2], '2026-12-02,13:00,Almuerzo,"Pollo, arroz",1.5,450,40.5,50,,manual,');
  });
});

describe('backup: recordatorio discreto', () => {
  const settings = { backupReminderDays: 21 };
  const now = new Date('2026-12-08T12:00:00Z');
  const all = (updatedAt) => ({ sessions: [{ createdAt: '2026-10-01T00:00:00Z', updatedAt }], bodyweight: [], sets: [] });
  test('no molesta si no hay datos', () => {
    assert.ok(!needsBackupReminder({ lastBackupAt: null, settings, all: { sessions: [], bodyweight: [], sets: [] }, now }));
  });
  test('recuerda si pasaron 21 días y hubo cambios', () => {
    assert.ok(needsBackupReminder({ lastBackupAt: '2026-11-01T00:00:00Z', settings, all: all('2026-11-20T00:00:00Z'), now }));
  });
  test('no recuerda si no hubo cambios desde el último backup', () => {
    assert.ok(!needsBackupReminder({ lastBackupAt: '2026-11-01T00:00:00Z', settings, all: all('2026-10-20T00:00:00Z'), now }));
  });
  test('respeta el "después"', () => {
    assert.ok(!needsBackupReminder({ lastBackupAt: '2026-11-01T00:00:00Z', snoozeUntil: '2026-12-10T00:00:00Z', settings, all: all('2026-11-20T00:00:00Z'), now }));
  });
});
