// Prueba la maquinaria de migraciones con una base temporal real de IndexedDB.
import { describe, test, assert } from './runner.js';
import { openDatabase, reqP, txDone, MIGRATIONS, DB_VERSION, STORES, migrateDump, applyRoutines, addToTemplate } from '../js/db.js';

const NAME = 'gym-test-' + Date.now();
const deleteDb = (name) => new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });

describe('db: migraciones', () => {
  test('instalación nueva: crea todos los stores y termina con las rutinas del usuario', async () => {
    const db = await openDatabase(NAME + '-real', MIGRATIONS);
    for (const s of STORES) assert.ok(db.objectStoreNames.contains(s), 'falta ' + s);
    const ex = await reqP(db.transaction('exercises').objectStore('exercises').getAll());
    const tpl = await reqP(db.transaction('templates').objectStore('templates').getAll());
    assert.ok(ex.length >= 15);
    assert.deepEqual(tpl.map((t) => t.name).sort(), ['Espalda', 'Piernas 1', 'Piernas 2', 'Push']);
    assert.ok(tpl.every((t) => t.items.every((i) => ex.some((e) => e.id === i.exerciseId))), 'plantillas con ejercicios inexistentes');
    db.close();
    await deleteDb(NAME + '-real');
  });

  test('actualizar a una versión nueva conserva datos y aplica transformaciones', async () => {
    const v1 = [{ version: 1, schema: (db) => db.createObjectStore('sets', { keyPath: 'id' }) }];
    let db = await openDatabase(NAME, v1);
    let tx = db.transaction('sets', 'readwrite');
    tx.objectStore('sets').put({ id: 'a', reps: 5 });
    tx.objectStore('sets').put({ id: 'b', reps: 0 });
    await txDone(tx);
    db.close();

    const v2 = [
      ...v1,
      {
        version: 2,
        schema: (db) => db.createObjectStore('meals', { keyPath: 'id' }),
        transform: { sets: (r) => (r.reps === 0 ? null : { ...r, rpe: null }) },
      },
    ];
    db = await openDatabase(NAME, v2);
    assert.equal(db.version, 2);
    assert.ok(db.objectStoreNames.contains('meals'));
    const rows = await reqP(db.transaction('sets').objectStore('sets').getAll());
    assert.deepEqual(rows, [{ id: 'a', reps: 5, rpe: null }]);
    db.close();
    await deleteDb(NAME);
  });

  test('v1 → v2 (comidas): conserva entrenamientos y agrega comidas y frecuentes', async () => {
    const name = NAME + '-v2';
    let db = await openDatabase(name, MIGRATIONS.slice(0, 1));
    let tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put({ id: 's1', date: '2026-12-01', name: 'Push' });
    await txDone(tx);
    db.close();
    db = await openDatabase(name, MIGRATIONS.slice(0, 2));
    assert.ok(db.objectStoreNames.contains('meals'));
    assert.ok(db.objectStoreNames.contains('foods'));
    const s = await reqP(db.transaction('sessions').objectStore('sessions').get('s1'));
    assert.equal(s.name, 'Push');
    const foods = await reqP(db.transaction('foods').objectStore('foods').getAll());
    assert.ok(foods.length >= 5, 'frecuentes de ejemplo');
    db.close();
    await deleteDb(name);
  });

  test('v2 → v3 (textos): agrega el store de textos sin tocar comidas', async () => {
    const name = NAME + '-v3';
    let db = await openDatabase(name, MIGRATIONS.slice(0, 2));
    let tx = db.transaction('meals', 'readwrite');
    tx.objectStore('meals').put({ id: 'm1', date: '2026-12-01', name: 'Pollo' });
    await txDone(tx);
    db.close();
    db = await openDatabase(name, MIGRATIONS.slice(0, 3));
    assert.ok(db.objectStoreNames.contains('inputs'));
    assert.ok(db.transaction('inputs').objectStore('inputs').indexNames.contains('status'));
    assert.equal((await reqP(db.transaction('meals').objectStore('meals').get('m1'))).name, 'Pollo');
    db.close();
    await deleteDb(name);
  });

  test('v3 → v4 (rutinas): carga Push, Espalda, Piernas 1 y 2 sin perder nada', async () => {
    const name = NAME + '-v4';
    let db = await openDatabase(name, MIGRATIONS.slice(0, 3));
    let tx = db.transaction(['exercises', 'templates', 'sessions', 'sets'], 'readwrite');
    // Un "Hip thrust" creado con palabras, una plantilla propia, un ejercicio con salto cambiado y una sesión vieja.
    tx.objectStore('exercises').put({ id: 'ex-abc', name: 'hip thrust', muscle: 'gluteos', kind: 'weight', increment: 5, aliases: [] });
    const banca = await reqP(tx.objectStore('exercises').get('ex-press-banca'));
    tx.objectStore('exercises').put({ ...banca, increment: 1.25 });
    tx.objectStore('templates').put({ id: 'tpl-mia', name: 'Brazos', order: 9, items: [] });
    tx.objectStore('sessions').put({ id: 's1', date: '2026-12-01', templateId: 'tpl-legs', status: 'done' });
    tx.objectStore('sets').put({ id: 'x1', sessionId: 's1', exerciseId: 'ex-sentadilla', weight: 80, reps: 8, done: true });
    await txDone(tx);
    db.close();
    db = await openDatabase(name, MIGRATIONS.slice(0, 4));
    const tpls = await reqP(db.transaction('templates').objectStore('templates').getAll());
    const exs = await reqP(db.transaction('exercises').objectStore('exercises').getAll());
    const ex = (id) => exs.find((e) => e.id === id);
    const tpl = (id) => tpls.find((t) => t.id === id);
    assert.deepEqual(['tpl-push', 'tpl-pull', 'tpl-legs', 'tpl-legs-2'].map((id) => tpl(id).name), ['Push', 'Espalda', 'Piernas 1', 'Piernas 2']);
    assert.equal(tpl('tpl-push').items.length, 7);
    assert.equal(tpl('tpl-pull').items.length, 8);
    assert.ok(tpl('tpl-legs').items.every((i) => i.sets === 3));
    assert.ok(tpl('tpl-mia'), 'las plantillas propias quedan');
    assert.equal(tpl('tpl-legs').items[2].exerciseId, 'ex-abc', 'reusa el hip thrust que ya existía');
    assert.equal(tpl('tpl-legs-2').items[2].exerciseId, 'ex-sentadilla-maquina');
    assert.ok(!exs.some((e) => e.id === 'ex-hip-thrust'), 'no duplica');
    assert.equal(ex('ex-abc').increment, 5);
    assert.equal(ex('ex-press-banca').increment, 1.25, 'respeta los ajustes');
    assert.equal(ex('ex-press-militar').name, 'Press militar con mancuernas');
    assert.equal(ex('ex-lagartijas-profundas').kind, 'bodyweight');
    assert.ok(ex('ex-curl-femoral').aliases.includes('leg curl'));
    assert.ok(ex('ex-sentadilla'), 'los ejercicios viejos quedan');
    assert.equal((await reqP(db.transaction('sets').objectStore('sets').get('x1'))).weight, 80);
    db.close();
    await deleteDb(name);
  });

  test('v4 → v5: agrega shrugs a Espalda antes de los curls, sin tocar lo demás', async () => {
    const name = NAME + '-v5';
    let db = await openDatabase(name, MIGRATIONS.slice(0, 4));
    let tx = db.transaction('templates', 'readwrite');
    // El usuario sacó el curl de bíceps y cambió las series del jalón.
    const pull = await reqP(tx.objectStore('templates').get('tpl-pull'));
    const items = pull.items.filter((i) => i.exerciseId !== 'ex-encogimientos' && i.exerciseId !== 'ex-curl-barra').map((i) => (i.exerciseId === 'ex-jalon-pecho' ? { ...i, sets: 4 } : i));
    tx.objectStore('templates').put({ ...pull, items });
    await txDone(tx);
    db.close();
    db = await openDatabase(name, MIGRATIONS.slice(0, 5));
    const t = await reqP(db.transaction('templates').objectStore('templates').get('tpl-pull'));
    const ids = t.items.map((i) => i.exerciseId);
    assert.deepEqual(ids.slice(-2), ['ex-encogimientos', 'ex-curl-martillo']);
    assert.equal(ids.filter((x) => x === 'ex-encogimientos').length, 1);
    assert.ok(!ids.includes('ex-curl-barra'), 'respeta lo que sacó');
    assert.equal(t.items.find((i) => i.exerciseId === 'ex-jalon-pecho').sets, 4);
    const shr = await reqP(db.transaction('exercises').objectStore('exercises').get('ex-encogimientos'));
    assert.equal(shr.name, 'Encogimientos de hombros');
    db.close();
    await deleteDb(name);
  });

  test('agregar a una plantilla: reusa un ejercicio por alias y no duplica', () => {
    const exs = [{ id: 'ex-x', name: 'Shrugs', aliases: [] }];
    const tpls = [{ id: 'tpl-pull', items: [{ exerciseId: 'ex-curl-barra' }] }];
    const r = addToTemplate(exs, tpls, { exerciseId: 'ex-encogimientos', templateId: 'tpl-pull', before: ['ex-curl-barra'], now: 'n' });
    assert.equal(r.exercises.length, 0);
    assert.deepEqual(r.templates[0].items.map((i) => i.exerciseId), ['ex-x', 'ex-curl-barra']);
    const again = addToTemplate(exs, r.templates, { exerciseId: 'ex-encogimientos', templateId: 'tpl-pull', now: 'n' });
    assert.equal(again.templates.length, 0);
  });

  test('rutinas: todos los ejercicios de las plantillas existen', () => {
    const out = applyRoutines([], [], '2026-12-13T00:00:00.000Z');
    const ids = new Set(out.exercises.map((e) => e.id));
    for (const t of out.templates) for (const i of t.items) assert.ok(ids.has(i.exerciseId), i.exerciseId);
    assert.ok(out.exercises.every((e) => !('rename' in e)));
  });

  test('un backup v1 importado recibe las frecuentes de ejemplo (y uno v2 conserva las suyas)', () => {
    const v1 = migrateDump({ sessions: [{ id: 's1' }] }, 1);
    assert.ok(v1.foods.length >= 5);
    assert.ok(v1.foods.every((f) => f.updatedAt < '2001'), 'fecha antigua para no ganar al combinar');
    assert.equal(v1.sessions.length, 1);
    const v2 = migrateDump({ foods: [{ id: 'mia' }] }, 2);
    assert.deepEqual(v2.foods, [{ id: 'mia' }]);
  });

  test('las versiones de MIGRATIONS son consecutivas', () => {
    MIGRATIONS.forEach((m, i) => assert.equal(m.version, i + 1));
    assert.equal(DB_VERSION, MIGRATIONS.length);
  });
});
