import { describe, test, assert } from './runner.js';
import {
  parseAIResponse, parseJSONLoose, extractText, callGemini, listModels, buildContext, buildUserMessage,
  matchExercise, weekdayOf, norm, AIError, cleanKey, looksLikeKey, errorFromResponse,
  pickModel, normSlot, interpretText, RESPONSE_SCHEMA, SYSTEM_PROMPT,
} from '../js/ai.js';

const exercises = [
  { id: 'ex-press-banca', name: 'Press de banca', muscle: 'pecho', kind: 'weight', increment: 2.5, aliases: ['banca', 'pecho plano'] },
  { id: 'ex-sentadilla', name: 'Sentadilla', muscle: 'cuadriceps', kind: 'weight', increment: 2.5, aliases: [] },
  { id: 'ex-dominadas', name: 'Dominadas', muscle: 'espalda', kind: 'bodyweight', increment: 2.5, aliases: [] },
  { id: 'ex-viejo', name: 'Pullover', muscle: 'pecho', kind: 'weight', archived: true, aliases: [] },
];
const foods = [{ id: 'food-huevos', name: 'Huevos', portion: '2 unidades', kcal: 144, protein: 12.6, fat: 9.6, carbs: 0.8 }];
const templates = [{ id: 'tpl-legs', name: 'Legs', items: [{ exerciseId: 'ex-sentadilla' }] }];
const ctx = { exercises, foods, templates, refDate: '2026-12-08' };

async function rejects(p, code) {
  try { await p; } catch (e) {
    assert.ok(e instanceof AIError, 'esperaba AIError, obtuve ' + e);
    if (code) assert.equal(e.code, code);
    return e;
  }
  throw new Error('esperaba un error');
}
const fakeFetch = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const geminiOK = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });

describe('IA: leer la respuesta de Gemini', () => {
  test('JSON limpio, entre ``` o con texto alrededor', () => {
    assert.deepEqual(parseJSONLoose('{"entries":[]}'), { entries: [] });
    assert.deepEqual(parseJSONLoose('```json\n{"entries":[1]}\n```'), { entries: [1] });
    assert.deepEqual(parseJSONLoose('Acá va: {"entries":[2]} listo'), { entries: [2] });
  });
  test('JSON roto → error de formato', async () => {
    await rejects(Promise.resolve().then(() => parseJSONLoose('{"entries": [')), 'formato');
  });
  test('extrae texto e ignora los "pensamientos" del modelo', () => {
    assert.equal(extractText({ candidates: [{ content: { parts: [{ text: 'pienso…', thought: true }, { text: '{"a":1}' }] } }] }), '{"a":1}');
  });
  test('respuesta bloqueada o vacía → error claro', async () => {
    await rejects(Promise.resolve().then(() => extractText({ promptFeedback: { blockReason: 'SAFETY' } })), 'bloqueado');
    await rejects(Promise.resolve().then(() => extractText({ candidates: [{ content: { parts: [] }, finishReason: 'MAX_TOKENS' }] })), 'formato');
  });
});

describe('IA: validación de entrenamientos', () => {
  test('reconoce ejercicios por id, nombre o alias (sin tildes ni mayúsculas)', () => {
    assert.equal(matchExercise({ exerciseId: 'ex-sentadilla' }, exercises).id, 'ex-sentadilla');
    assert.equal(matchExercise({ exerciseId: 'inventado', name: 'BANCA' }, exercises).id, 'ex-press-banca');
    assert.equal(matchExercise({ name: 'Sentadílla' }, exercises).id, 'ex-sentadilla');
    assert.equal(matchExercise({ name: 'Hip thrust' }, exercises), null);
  });
  test('arma el entrenamiento, marca ejercicios nuevos y descarta series inválidas', () => {
    const r = parseAIResponse(JSON.stringify({
      entries: [{
        type: 'workout', date: '2026-12-07', name: null, templateId: 'tpl-legs',
        exercises: [
          { exerciseId: 'ex-sentadilla', name: 'Sentadilla', sets: [{ weight: 80, reps: 8 }, { weight: 80, reps: 0 }, { weight: '82,5', reps: 6 }] },
          { exerciseId: null, name: 'hip thrust', muscle: 'gluteos', sets: [{ weight: 100, reps: 10 }] },
          { exerciseId: null, name: 'Sentadilla', sets: [{ weight: 85, reps: 5 }] },
          { exerciseId: null, name: 'Estocadas', sets: [] },
        ],
      }],
    }), ctx);
    const w = r.entries[0];
    assert.equal(w.name, 'Legs', 'nombre de la plantilla');
    assert.equal(w.date, '2026-12-07');
    const sq = w.exercises.find((e) => e.exerciseId === 'ex-sentadilla');
    assert.deepEqual(sq.sets, [{ weight: 80, reps: 8 }, { weight: 82.5, reps: 6 }, { weight: 85, reps: 5 }], 'une duplicados y acepta coma decimal');
    const ht = w.exercises.find((e) => e.isNew);
    assert.equal(ht.name, 'Hip thrust');
    assert.equal(ht.muscle, 'gluteos');
    assert.ok(r.warnings.some((x) => x.includes('Estocadas')));
  });
  test('peso corporal: lastre 0 es válido', () => {
    const r = parseAIResponse({ entries: [{ type: 'workout', date: '2026-12-08', exercises: [{ name: 'dominadas', sets: [{ weight: 0, reps: 8 }] }] }] }, ctx);
    assert.deepEqual(r.entries[0].exercises[0].sets, [{ weight: 0, reps: 8 }]);
  });
  test('ejercicios archivados no se reconocen por id falso', () => {
    const r = parseAIResponse({ entries: [{ type: 'workout', date: '2026-12-08', exercises: [{ exerciseId: 'ex-nope', name: 'Remo con mancuerna', sets: [{ weight: 20, reps: 10 }] }] }] }, ctx);
    assert.ok(r.entries[0].exercises[0].isNew);
  });
  test('fechas: futuras o inválidas pasan a la fecha del texto, con aviso', () => {
    const r = parseAIResponse({ entries: [
      { type: 'bodyweight', date: '2026-12-25', kg: 80 },
      { type: 'bodyweight', date: 'ayer', kg: 80.26 },
    ] }, ctx);
    assert.deepEqual(r.entries.map((e) => e.date), ['2026-12-08', '2026-12-08']);
    assert.equal(r.entries[1].kg, 80.3);
    assert.equal(r.warnings.length, 2);
  });
});

describe('IA: validación de comidas y peso', () => {
  test('comida estimada: calcula kcal si faltan y elige momento por la hora', () => {
    const r = parseAIResponse({ entries: [{ type: 'meal', date: '2026-12-08', time: '21:30', name: 'Milanesa con puré', protein: 40, carbs: 50, fat: 20 }] }, ctx);
    const m = r.entries[0];
    assert.equal(m.kcal, 540);
    assert.equal(m.slot, 'cena');
    assert.equal(m.foodId, null);
  });
  test('frecuente: usa la frecuente × porciones si no vienen valores', () => {
    const r = parseAIResponse({ entries: [{ type: 'meal', date: '2026-12-08', slot: 'desayuno', foodId: 'food-huevos', qty: 2 }] }, ctx);
    const m = r.entries[0];
    assert.equal(m.name, 'Huevos');
    assert.equal(m.qty, 2);
    assert.equal(m.kcal, 288);
    assert.equal(m.protein, 25.2);
  });
  test('peso corporal fuera de rango se descarta', () => {
    const r = parseAIResponse({ entries: [{ type: 'bodyweight', date: '2026-12-08', kg: 8 }], questions: ['¿Quisiste decir 80 kg?'] }, ctx);
    assert.equal(r.entries.length, 0);
    assert.equal(r.questions[0], '¿Quisiste decir 80 kg?');
  });
  test('nada para registrar ni preguntas → error "vacío"', async () => {
    await rejects(Promise.resolve().then(() => parseAIResponse('{"entries":[]}', ctx)), 'vacio');
  });
  test('sin lista de entries → error de formato', async () => {
    await rejects(Promise.resolve().then(() => parseAIResponse('{"hola":1}', ctx)), 'formato');
  });
});

describe('IA: llamada y errores', () => {
  test('sin clave no llama', async () => {
    let called = false;
    await rejects(callGemini({ key: '', model: 'm', system: '', user: '', fetchImpl: async () => { called = true; } }), 'sin-clave');
    assert.ok(!called);
  });
  test('manda la clave en un header (no en la URL) y devuelve el texto', async () => {
    let req;
    const txt = await callGemini({ key: 'K123', model: 'gemini-x', system: 's', user: 'u', fetchImpl: async (url, init) => { req = { url, init }; return fakeFetch(200, geminiOK('{"entries":[]}'))(); } });
    assert.equal(txt, '{"entries":[]}');
    assert.ok(!req.url.includes('K123'));
    assert.equal(req.init.headers['x-goog-api-key'], 'K123');
    assert.ok(req.url.endsWith('/models/gemini-x:generateContent'));
    assert.equal(JSON.parse(req.init.body).generationConfig.responseMimeType, 'application/json');
  });
  test('errores de la API → mensajes claros', async () => {
    const call = (status, body) => callGemini({ key: 'k', model: 'm', system: '', user: '', fetchImpl: fakeFetch(status, body) });
    await rejects(call(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }), 'clave');
    await rejects(call(403, { error: { message: 'denied' } }), 'clave');
    await rejects(call(404, { error: { message: 'models/x is not found' } }), 'modelo');
    await rejects(call(429, { error: { message: 'quota' } }), 'limite');
    await rejects(call(503, {}), 'servicio');
  });
  test('sin red → error "sin-red"', async () => {
    await rejects(callGemini({ key: 'k', model: 'm', system: '', user: '', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), 'sin-red');
  });
  test('si el modelo no acepta el esquema, reintenta una vez sin él', async () => {
    const bodies = [];
    const txt = await callGemini({
      key: 'k', model: 'm', system: '', user: '',
      fetchImpl: async (url, init) => {
        bodies.push(JSON.parse(init.body));
        return bodies.length === 1 ? fakeFetch(400, { error: { message: 'Invalid JSON payload: response_schema not supported' } })() : fakeFetch(200, geminiOK('{"entries":[]}'))();
      },
    });
    assert.equal(txt, '{"entries":[]}');
    assert.ok(bodies[0].generationConfig.responseSchema);
    assert.ok(!bodies[1].generationConfig.responseSchema);
  });
  test('lista solo modelos de texto Gemini', async () => {
    const list = await listModels('k', fakeFetch(200, { models: [
      { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
    ] }));
    assert.deepEqual(list.map((m) => m.id), ['gemini-2.5-flash']);
  });
});

describe('IA: contexto', () => {
  test('día de la semana y mensaje con fecha de referencia', () => {
    assert.equal(weekdayOf('2026-12-08'), 'martes');
    assert.ok(buildUserMessage('ayer piernas', '2026-12-08', '18:30').includes('2026-12-08 (martes)'));
    assert.equal(norm('  Sentadílla  BÚLGARA '), 'sentadilla bulgara');
  });
  test('incluye ejercicios activos, plantillas, últimas sesiones con series y frecuentes', () => {
    const txt = buildContext({
      exercises, templates, foods, bodyweight: [{ date: '2026-12-01', kg: 80.2 }],
      sessions: [
        { id: 's1', date: '2026-12-01', name: 'Legs', templateId: 'tpl-legs', startedAt: '1' },
        { id: 's2', date: '2026-12-20', name: 'Futuro', startedAt: '2' },
      ],
      sets: [
        { sessionId: 's1', exerciseId: 'ex-sentadilla', order: 0, weight: 80, reps: 8, done: true },
        { sessionId: 's1', exerciseId: 'ex-sentadilla', order: 1, weight: 82.5, reps: 6, done: true },
        { sessionId: 's1', exerciseId: 'ex-sentadilla', order: 2, weight: 85, reps: 5, done: false },
        { sessionId: 's2', exerciseId: 'ex-sentadilla', order: 0, weight: 90, reps: 5, done: true },
      ],
      refDate: '2026-12-08',
    });
    assert.ok(txt.includes('ex-press-banca | Press de banca'));
    assert.ok(!txt.includes('Pullover'), 'sin archivados');
    assert.ok(txt.includes('2026-12-01 (martes, hace 7 días) · Legs [tpl-legs] → ex-sentadilla: 80x8, 82.5x6'));
    assert.ok(!txt.includes('85x5'), 'solo series hechas');
    assert.ok(!txt.includes('Futuro'), 'nada posterior a la fecha de referencia');
    assert.ok(txt.includes('food-huevos | Huevos'));
    assert.ok(txt.includes('80.2 kg (2026-12-01)'));
  });
});

test('claves: formato nuevo AQ. y limpieza de lo pegado', () => {
  assert.ok(looksLikeKey('AIzaSyD-abcdefghijklmnopqrstuvwxyz12345'));
  assert.ok(looksLikeKey('AQ.Ab8RN6abcdefghijklmnopqrstuvwxyz_-123'));
  assert.ok(!looksLikeKey('hola que tal'));
  assert.ok(!looksLikeKey('corta'));
  assert.equal(cleanKey('  "AQ.Ab8RN6abc\n def"  '), 'AQ.Ab8RN6abcdef');
});

test('errores de clave de Google Cloud con mensaje claro', () => {
  const disabled = errorFromResponse(403, { error: { message: 'Generative Language API has not been used in project 123 before or it is disabled.', details: [{ reason: 'SERVICE_DISABLED' }] } });
  assert.equal(disabled.code, 'clave');
  assert.ok(/Generative Language API/.test(disabled.message));
  const tokenType = errorFromResponse(401, { error: { message: 'Request had invalid authentication credentials.', details: [{ reason: 'ACCESS_TOKEN_TYPE_UNSUPPORTED' }] } });
  assert.ok(/aistudio/.test(tokenType.message));
  assert.equal(errorFromResponse(429, {}).code, 'limite');
});


describe('IA: comidas (formato nuevo y respuestas desprolijas)', () => {
  test('formato pedido {workouts, meals, bodyweights}: una comida por plato, con porción', () => {
    const r = parseAIResponse({
      workouts: [],
      meals: [
        { date: '2026-12-08', slot: 'desayuno', name: 'Café con leche y 2 medialunas', portion: '1 taza + 2 medialunas', kcal: 420, protein: 11, fat: 18, carbs: 52 },
        { date: '2026-12-08', slot: 'almuerzo', name: 'Milanesa con puré', portion: '1 milanesa + 1 plato', kcal: 780, protein: 42, fat: 35, carbs: 70 },
        { date: '2026-12-08', slot: 'cena', name: 'Fideos con tuco', portion: '1 plato', kcal: 650, protein: 22, fat: 12, carbs: 110 },
      ],
      bodyweights: [{ date: '2026-12-08', kg: 80.1 }],
      questions: [],
    }, ctx);
    assert.equal(r.entries.length, 4);
    const meals = r.entries.filter((e) => e.type === 'meal');
    assert.deepEqual(meals.map((m) => m.slot), ['desayuno', 'almuerzo', 'cena']);
    assert.equal(meals[1].kcal, 780);
    assert.equal(meals[1].portion, '1 milanesa + 1 plato');
    assert.equal(r.entries[3].kg, 80.1);
    assert.equal(r.warnings.length, 0);
  });
  test('comida con sub-elementos y nombres de campos en español/inglés', () => {
    const r = parseAIResponse({ meals: [
      { date: '2026-12-08', slot: 'Lunch', items: [
        { nombre: 'Ensalada', calorias: '150', proteinas: 3, grasas: 9, carbohidratos: 12 },
        { name: 'Pollo grillado', calories: 330, protein_g: 55, fat_g: 11, carbs_g: 0 },
      ] },
    ] }, ctx);
    assert.equal(r.entries.length, 2);
    assert.deepEqual(r.entries.map((e) => [e.name, e.slot, e.kcal]), [['Ensalada', 'almuerzo', 150], ['Pollo grillado', 'almuerzo', 330]]);
    assert.equal(r.entries[1].protein, 55);
  });
  test('sin calorías ni macros → avisa para completarlas', () => {
    const r = parseAIResponse({ meals: [{ date: '2026-12-08', slot: 'almuerzo', name: 'Algo' }] }, ctx);
    assert.equal(r.entries[0].kcal, null);
    assert.ok(r.warnings.some((w) => /no estimó las calorías/.test(w)));
  });
  test('momentos del día en distintas formas', () => {
    assert.equal(normSlot('Desayuno'), 'desayuno');
    assert.equal(normSlot('dinner'), 'cena');
    assert.equal(normSlot('a la tarde'), 'merienda');
    assert.equal(normSlot('postre'), 'snack');
    assert.equal(normSlot('???'), null);
  });
  test('el esquema exige calorías y macros en cada comida', () => {
    const req = RESPONSE_SCHEMA.properties.meals.items.required;
    for (const k of ['slot', 'name', 'portion', 'kcal', 'protein', 'fat', 'carbs']) assert.ok(req.includes(k), k);
  });
});

describe('IA: modelo', () => {
  test('elige el alias "flash-latest" o el flash estable más nuevo', () => {
    assert.equal(pickModel(['gemini-2.5-pro', 'gemini-flash-latest', 'gemini-3.5-flash']), 'gemini-flash-latest');
    assert.equal(pickModel(['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-preview-11-2026', 'gemini-3.5-pro']), 'gemini-3.5-flash');
    assert.equal(pickModel([{ id: 'gemini-3.8-flash-preview' }, { id: 'gemini-3.5-pro' }]), 'gemini-3.8-flash-preview');
    assert.equal(pickModel([]), null);
  });
  test('si el modelo configurado no existe, usa otro disponible', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      if (/gemini-viejo:generateContent/.test(url)) return { ok: false, status: 404, json: async () => ({ error: { message: 'not found' } }) };
      if (/\/models\?/.test(url)) return { ok: true, status: 200, json: async () => ({ models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] }) };
      return { ok: true, status: 200, json: async () => geminiOK(JSON.stringify({ workouts: [], meals: [], bodyweights: [{ date: '2026-12-08', kg: 80 }], questions: [] })) };
    };
    const all = { exercises, templates, sessions: [], sets: [], foods, bodyweight: [] };
    const r = await interpretText('me pesé 80', { all, refDate: '2026-12-08', refTime: '09:00', config: { key: 'k', model: 'gemini-viejo' }, fetchImpl });
    assert.equal(r.model, 'gemini-3.5-flash');
    assert.equal(r.entries[0].kg, 80);
    assert.ok(calls.some((u) => /gemini-3\.5-flash:generateContent/.test(u)));
  });
});

test('contexto: comidas recientes para repetir valores', () => {
  const txt = buildContext({ exercises, templates, sessions: [], sets: [], foods, bodyweight: [], refDate: '2026-12-08',
    meals: [
      { date: '2026-12-07', time: '13:00', slot: 'almuerzo', name: 'Milanesa con puré', kcal: 780, protein: 42, fat: 35, carbs: 70 },
      { date: '2026-11-01', time: '13:00', slot: 'almuerzo', name: 'Muy vieja', kcal: 1, protein: 1, fat: 1, carbs: 1 },
    ] });
  assert.ok(txt.includes('2026-12-07 (lunes) | almuerzo | Milanesa con puré | 780 kcal, P 42 g'));
  assert.ok(!txt.includes('Muy vieja'));
});


test('contexto: alcanza para 3 semanas aunque se carguen muchos platos por día', () => {
  const meals = [];
  for (let d = 1; d <= 21; d++) for (let k = 0; k < 6; k++) {
    const date = `2026-11-${String(30 - d + 1).padStart(2, '0')}`;
    meals.push({ date, time: `1${k}:00`, slot: 'almuerzo', name: `Plato ${d}-${k}`, kcal: 100, protein: 1, fat: 1, carbs: 1 });
  }
  const txt = buildContext({ exercises, templates, sessions: [], sets: [], foods, bodyweight: [], refDate: '2026-11-30', meals });
  assert.ok(txt.includes('Plato 1-0'));
  assert.ok(txt.includes('Plato 21-5'), 'la comida de hace 20 días sigue');
  assert.ok(/TODOS los elementos de ese momento/.test(SYSTEM_PROMPT));
});
