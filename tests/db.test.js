// Prueba la maquinaria de migraciones con una base temporal real de IndexedDB.
import { describe, test, assert } from './runner.js';
import { openDatabase, reqP, txDone, MIGRATIONS, DB_VERSION, STORES } from '../js/db.js';

const NAME = 'gym-test-' + Date.now();
const deleteDb = (name) => new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });

describe('db: migraciones', () => {
  test('la migración v1 crea todos los stores y carga ejercicios y plantillas por defecto', async () => {
    const db = await openDatabase(NAME + '-real', MIGRATIONS);
    for (const s of STORES) assert.ok(db.objectStoreNames.contains(s), 'falta ' + s);
    const ex = await reqP(db.transaction('exercises').objectStore('exercises').getAll());
    const tpl = await reqP(db.transaction('templates').objectStore('templates').getAll());
    assert.ok(ex.length >= 15);
    assert.deepEqual(tpl.map((t) => t.name).sort(), ['Legs', 'Pull', 'Push']);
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

  test('las versiones de MIGRATIONS son consecutivas', () => {
    MIGRATIONS.forEach((m, i) => assert.equal(m.version, i + 1));
    assert.equal(DB_VERSION, MIGRATIONS.length);
  });
});
