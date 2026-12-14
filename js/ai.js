// Registro con IA (Gemini) — OPCIONAL. Todo funciona sin esto.
// - La clave y el modelo se guardan solo en este teléfono (localStorage, no van en los backups).
// - Se llama a la API REST directo desde el navegador (clave en un header, nunca en la URL).
// - La respuesta se valida y normaliza acá (puro, testeado) y SIEMPRE se muestra para confirmar.
import { isValidDateKey, daysBetween } from './util.js';
import { MUSCLES, MEAL_SLOTS } from './defaults.js';
import { normalizeMacros, scaleFood, slotForTime } from './nutrition.js';
import { sessionKey } from './calc.js';

// Alias que Google mantiene apuntando al último "flash" (los modelos con número se retiran con el tiempo).
export const DEFAULT_MODEL = 'gemini-flash-latest';
const API = 'https://generativelanguage.googleapis.com/v1beta';
const CONFIG_KEY = 'gym.ai';

// ---------- configuración (solo en el teléfono) ----------
export function getAIConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    return { key: c.key || '', model: c.model || DEFAULT_MODEL };
  } catch {
    return { key: '', model: DEFAULT_MODEL };
  }
}
export function setAIConfig(patch) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ ...getAIConfig(), ...patch }));
}
export const hasAIKey = () => !!getAIConfig().key;

// ---------- errores ----------
export class AIError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // sin-clave | sin-red | clave | modelo | limite | servicio | tiempo | bloqueado | formato | vacio
  }
}

// ---------- contexto ----------
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export function weekdayOf(k) {
  const [y, m, d] = k.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
const n = (v) => (v == null ? '?' : String(Math.round(v * 100) / 100));

/** Texto con lo que la IA necesita saber: ejercicios, plantillas, últimas sesiones, frecuentes, peso. */
export function buildContext({ exercises, templates, sessions, sets, foods = [], meals = [], bodyweight = [], refDate, maxSessions = 15, maxMeals = 150, mealDays = 21 }) {
  const lines = [];
  lines.push('EJERCICIOS (id | nombre | grupo | salto de peso | tipo | alias):');
  for (const e of exercises.filter((x) => !x.archived)) {
    lines.push(`${e.id} | ${e.name} | ${e.muscle} | ${n(e.increment ?? 2.5)} kg | ${e.kind === 'bodyweight' ? 'peso corporal (weight = lastre, 0 si no hay)' : 'con peso'}${e.aliases?.length ? ' | ' + e.aliases.join(', ') : ''}`);
  }
  lines.push('', 'PLANTILLAS (id | nombre | ejercicios):');
  for (const t of templates) lines.push(`${t.id} | ${t.name} | ${t.items.map((i) => i.exerciseId).join(', ')}`);

  const done = new Set(sets.filter((s) => s.done).map((s) => s.sessionId));
  const recent = sessions
    .filter((s) => s.date <= refDate && done.has(s.id))
    .sort((a, b) => (sessionKey(a) < sessionKey(b) ? 1 : -1))
    .slice(0, maxSessions);
  lines.push('', `ÚLTIMOS ENTRENAMIENTOS (más reciente primero; series como peso x reps):`);
  if (!recent.length) lines.push('(ninguno)');
  for (const s of recent) {
    const byEx = new Map();
    for (const st of sets.filter((x) => x.sessionId === s.id && x.done).sort((a, b) => a.order - b.order)) {
      if (!byEx.has(st.exerciseId)) byEx.set(st.exerciseId, []);
      byEx.get(st.exerciseId).push(`${n(st.weight)}x${st.reps}`);
    }
    const exs = [...byEx.entries()].map(([id, ss]) => `${id}: ${ss.join(', ')}`).join(' | ');
    lines.push(`- ${s.date} (${weekdayOf(s.date)}, hace ${daysBetween(s.date, refDate)} días) · ${s.name}${s.templateId ? ` [${s.templateId}]` : ''} → ${exs}`);
  }

  lines.push('', 'COMIDAS FRECUENTES (id | nombre | porción | por porción: kcal, proteína, grasas, carbohidratos):');
  if (!foods.length) lines.push('(ninguna)');
  for (const f of foods) lines.push(`${f.id} | ${f.name} | ${f.portion || '1 porción'} | ${n(f.kcal)} kcal, P ${n(f.protein)} g, G ${n(f.fat)} g, C ${n(f.carbs)} g`);

  const recentMeals = meals
    .filter((m) => m.date <= refDate && daysBetween(m.date, refDate) <= mealDays)
    .sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? 1 : -1))
    .slice(0, maxMeals);
  lines.push('', `COMIDAS RECIENTES (últimos ${mealDays} días, más reciente primero; fecha | momento | nombre | kcal, proteína, grasas, carbohidratos):`);
  if (!recentMeals.length) lines.push('(ninguna)');
  for (const m of recentMeals) lines.push(`- ${m.date} (${weekdayOf(m.date)}) | ${m.slot} | ${m.name}${m.foodId ? ` [${m.foodId}]` : ''} | ${n(m.kcal)} kcal, P ${n(m.protein)} g, G ${n(m.fat)} g, C ${n(m.carbs)} g`);

  const lastBw = [...bodyweight].filter((b) => b.date <= refDate).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  lines.push('', `ÚLTIMO PESO CORPORAL: ${lastBw ? `${n(lastBw.kg)} kg (${lastBw.date})` : 'sin registros'}`);
  return lines.join('\n');
}

export const SYSTEM_PROMPT = `Sos el asistente de registro de una app de gimnasio personal (Argentina, kilos, español rioplatense).
Convertís lo que el usuario escribe o dicta en registros. Respondés SOLO con un objeto JSON con esta forma exacta:

{
  "workouts": [ { "date": "YYYY-MM-DD", "name": "Piernas", "templateId": "tpl-legs" | null, "note": "" ,
                  "exercises": [ { "exerciseId": "ex-sentadilla" | null, "name": "Sentadilla", "muscle": null, "sets": [ { "weight": 80, "reps": 8 } ] } ] } ],
  "meals": [ { "date": "YYYY-MM-DD", "time": "HH:MM" | null, "slot": "desayuno|almuerzo|merienda|cena|snack",
               "name": "Milanesa de carne con puré", "portion": "1 milanesa grande + 1 plato de puré (≈ 350 g)",
               "foodId": null, "qty": null, "kcal": 780, "protein": 42, "fat": 35, "carbs": 70 } ],
  "bodyweights": [ { "date": "YYYY-MM-DD", "kg": 79.8 } ],
  "questions": [ "pregunta corta si algo fue ambiguo" ]
}

Reglas generales:
1. Fechas YYYY-MM-DD relativas a la FECHA DE REFERENCIA: "hoy" = esa fecha, "ayer" = un día antes, "el martes" = el martes más reciente anterior o igual. Nunca una fecha futura.
2. No agregues entrenamientos, comidas ni pesajes que el usuario no mencionó. Las listas que no correspondan van vacías ([]).
3. Si algo es ambiguo, elegí la interpretación más probable y agregá una pregunta corta en "questions".

Entrenamientos:
4. Usá el exerciseId de la lista cuando coincide (por nombre, alias o sinónimo obvio: "banca" = press de banca). Si no está, exerciseId = null, name = nombre claro en español y muscle = uno de: ${Object.keys(MUSCLES).join(', ')}.
5. "lo de siempre", "igual que el martes", "la rutina de piernas": copiá ejercicios, series, pesos y reps del entrenamiento de referencia en ÚLTIMOS ENTRENAMIENTOS. "más peso" o "subí" sin número = sumar el salto de peso del ejercicio a cada serie; "menos peso" = restarlo. Si dice el peso pero no las series, usá series y reps de la última vez de ese ejercicio.
6. En ejercicios de peso corporal, weight es el lastre (0 si no hay).

Comidas (MUY IMPORTANTE):
7. Un elemento de "meals" por cada plato o alimento que mencione (ej: "milanesa con puré y una manzana" = 2 elementos: la milanesa con puré y la manzana). Cada uno con su "slot".
8. El slot sale de lo que dice ("desayuné", "almorcé", "merendé", "cené", "a la tarde", "de postre" = el de esa comida, "picoteé" = snack) o de la hora. Si cuenta todo el día, repartí cada cosa en su momento.
9. SIEMPRE estimá kcal, protein, fat y carbs (en gramos) de cada elemento. El usuario no pesa la comida: asumí porciones típicas de Argentina para un adulto que entrena y escribí en "portion" qué porción supusiste. Nunca dejes esos valores en null ni en 0 salvo que de verdad sean ~0 (agua, café solo, mate sin azúcar ≈ 0-5 kcal). Los valores son del total de esa porción, no por 100 g. Que kcal ≈ 4·protein + 4·carbs + 9·fat.
10. Si dice cantidades ("2 huevos", "200 g de pollo", "un plato grande"), usalas para la estimación.
11. Si coincide con una COMIDA FRECUENTE, usá su foodId, qty = porciones y sus valores × qty.
12. Si es algo que ya comió (COMIDAS RECIENTES: mismo plato, "lo mismo que ayer", "el desayuno de siempre"), usá el mismo nombre y los mismos valores, así los registros quedan parejos.
13. "El mismo almuerzo (desayuno, cena…) que ayer / el martes / el otro día": copiá TODOS los elementos de ese momento de ese día, cada uno con su nombre y valores, con la fecha nueva. "El otro día" sin precisar = el más reciente de ese momento que no sea el mismo día; si hay varios distintos posibles, elegí el más reciente y preguntá en "questions" (nombrando el día que usaste). Si no lo encontrás en COMIDAS RECIENTES, no inventes: devolvé "meals" vacío y preguntá qué comió.`;

export function buildUserMessage(text, refDate, refTime) {
  return `FECHA DE REFERENCIA: ${refDate} (${weekdayOf(refDate)}), hora ${refTime || '?'}.\n\nTEXTO DEL USUARIO:\n"""\n${text}\n"""`;
}

// Esquema de respuesta (subconjunto OpenAPI que acepta Gemini). Una lista por tipo, así cada una exige sus campos.
const NUM = { type: 'NUMBER', nullable: true };
const STR = { type: 'STRING', nullable: true };
export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    workouts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING' },
          name: { type: 'STRING' },
          templateId: STR,
          note: STR,
          exercises: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                exerciseId: STR,
                name: { type: 'STRING' },
                muscle: STR,
                sets: { type: 'ARRAY', items: { type: 'OBJECT', properties: { weight: { type: 'NUMBER' }, reps: { type: 'INTEGER' } }, required: ['weight', 'reps'] } },
              },
              required: ['name', 'sets'],
            },
          },
        },
        required: ['date', 'name', 'exercises'],
      },
    },
    meals: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING' },
          time: STR,
          slot: { type: 'STRING', enum: Object.keys(MEAL_SLOTS) },
          name: { type: 'STRING' },
          portion: { type: 'STRING' },
          foodId: STR,
          qty: NUM,
          kcal: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
        },
        required: ['date', 'slot', 'name', 'portion', 'kcal', 'protein', 'fat', 'carbs'],
      },
    },
    bodyweights: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { date: { type: 'STRING' }, kg: { type: 'NUMBER' } }, required: ['date', 'kg'] },
    },
    questions: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['workouts', 'meals', 'bodyweights', 'questions'],
};

// ---------- llamada ----------
/** Limpia lo pegado: espacios, saltos de línea y comillas alrededor. */
export function cleanKey(s) {
  return String(s || '').replace(/\s+/g, '').replace(/^["'“”]+|["'“”]+$/g, '');
}

/** Formato de clave de Google: el clásico "AIza…" o el nuevo "AQ.…" (letras, números, - _ y .). */
export function looksLikeKey(s) {
  return /^[\w.-]{20,}$/.test(s);
}

export function errorFromResponse(status, body) {
  const msg = body?.error?.message || '';
  const reason = JSON.stringify(body?.error?.details || '');
  const all = msg + ' ' + reason;
  if (status === 400 && /API_KEY_INVALID|API key/i.test(all)) return new AIError('clave', 'La clave de Gemini no es válida. Revisala en Ajustes.');
  if (/SERVICE_DISABLED|has not been used in project|is disabled/i.test(all)) {
    return new AIError('clave', 'Esa clave es de un proyecto de Google Cloud que no tiene activada la API de Gemini (Generative Language API). Creá la clave en aistudio.google.com o activá esa API en el proyecto.');
  }
  if (/ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(all)) {
    return new AIError('clave', 'Google no acepta ese tipo de clave para Gemini. Creá una nueva en aistudio.google.com → Get API key.');
  }
  if (/API_KEY_SERVICE_BLOCKED|API_KEY_.*RESTRICT|referer|restricted/i.test(all)) {
    return new AIError('clave', 'La clave tiene restricciones que no permiten usar Gemini desde esta app. Sacale las restricciones o creá otra en aistudio.google.com.');
  }
  if (status === 401 || status === 403) return new AIError('clave', `Gemini rechazó la clave (sin permiso)${msg ? ': ' + msg.slice(0, 100) : ''}. Revisala en Ajustes.`);
  if (status === 404) return new AIError('modelo', 'Ese modelo de Gemini no existe o no está disponible. Elegí otro en Ajustes.');
  if (status === 429) return new AIError('limite', 'Se alcanzó el límite gratuito de Gemini por ahora. Probá más tarde.');
  if (status >= 500) return new AIError('servicio', 'Gemini no está respondiendo bien en este momento.');
  return new AIError('servicio', `Gemini devolvió un error (${status}${msg ? ': ' + msg.slice(0, 120) : ''}).`);
}

/** Extrae el texto de una respuesta de generateContent (ignora "pensamientos"). */
export function extractText(json) {
  const cand = json?.candidates?.[0];
  if (!cand) {
    if (json?.promptFeedback?.blockReason) throw new AIError('bloqueado', 'Gemini no quiso procesar ese texto.');
    throw new AIError('formato', 'Gemini no devolvió ninguna respuesta.');
  }
  const text = (cand.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (!text.trim()) {
    if (cand.finishReason === 'SAFETY') throw new AIError('bloqueado', 'Gemini no quiso procesar ese texto.');
    throw new AIError('formato', 'Gemini devolvió una respuesta vacía.');
  }
  return text;
}

/**
 * Llama a Gemini y devuelve el texto (JSON) de la respuesta. Lanza AIError con un mensaje para el usuario.
 * fetchImpl se puede reemplazar en tests.
 */
export async function callGemini({ key, model, system, user, schema = RESPONSE_SCHEMA, timeoutMs = 60000, fetchImpl = globalThis.fetch }) {
  if (!key) throw new AIError('sin-clave', 'No hay clave de Gemini configurada.');
  if (globalThis.navigator && navigator.onLine === false) throw new AIError('sin-red', 'No hay conexión a internet.');
  const body = (withSchema) => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', ...(withSchema && schema ? { responseSchema: schema } : {}) },
  });
  const attempt = async (withSchema) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body(withSchema)),
        signal: ctrl.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw new AIError('tiempo', 'Gemini tardó demasiado en responder.');
      throw new AIError('sin-red', 'No se pudo conectar con Gemini (¿hay internet?).');
    } finally {
      clearTimeout(timer);
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      // Algunos modelos no aceptan el esquema: se reintenta una vez sin él (la validación propia igual corre).
      if (withSchema && res.status === 400 && !/API_KEY|API key/i.test(JSON.stringify(json?.error || ''))) return attempt(false);
      throw errorFromResponse(res.status, json);
    }
    return extractText(json);
  };
  return attempt(true);
}

/** Modelos disponibles para esa clave que sirven para generar texto. */
export async function listModels(key, fetchImpl = globalThis.fetch) {
  let res;
  try {
    res = await fetchImpl(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
  } catch {
    throw new AIError('sin-red', 'No se pudo conectar con Gemini (¿hay internet?).');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw errorFromResponse(res.status, json);
  return (json?.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), label: m.displayName || m.name }))
    .filter((m) => /gemini/i.test(m.id) && !/(embed|tts|image|audio|live|vision)/i.test(m.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * El mejor modelo para esto entre los disponibles: el alias "gemini-flash-latest" si está;
 * si no, el "flash" (no lite) estable de versión más alta. null si no hay ninguno.
 */
export function pickModel(models) {
  const ids = models.map((m) => (typeof m === 'string' ? m : m.id)).filter((id) => /^gemini-/.test(id));
  if (ids.includes('gemini-flash-latest')) return 'gemini-flash-latest';
  const version = (id) => parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const rank = (id) => [
    /flash/.test(id) && !/lite/.test(id) ? 2 : /flash/.test(id) ? 1 : 0,
    /(preview|exp|latest|\d{2}-\d{2})/.test(id) ? 0 : 1,
    version(id),
  ];
  const cmp = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a.localeCompare(b); };
  return ids.sort(cmp)[0] || null;
}

// ---------- validación de la respuesta ----------
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const numOr = (v, d = null) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : d);

/** Saca el JSON aunque venga entre ``` o con texto alrededor. */
export function parseJSONLoose(text) {
  const t = String(text ?? '').trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], t];
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) candidates.push(t.slice(a, b + 1));
  for (const c of candidates) {
    if (!c) continue;
    try { return JSON.parse(c); } catch { /* sigue */ }
  }
  throw new AIError('formato', 'La respuesta de Gemini no se pudo leer.');
}

/** Busca un ejercicio conocido por id, nombre o alias (sin importar tildes ni mayúsculas). */
export function matchExercise(item, exercises) {
  if (item.exerciseId) {
    const byId = exercises.find((e) => e.id === item.exerciseId);
    if (byId) return byId;
  }
  const q = norm(item.name);
  if (!q) return null;
  return exercises.find((e) => norm(e.name) === q || (e.aliases || []).some((a) => norm(a) === q)) || null;
}

const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k]; return null; };
const KCAL = ['kcal', 'calories', 'calorias', 'calorías', 'cal', 'energia', 'energía'];
const PROT = ['protein', 'proteina', 'proteína', 'proteinas', 'proteínas', 'protein_g', 'proteins'];
const FAT = ['fat', 'grasa', 'grasas', 'fat_g', 'fats', 'lipidos'];
const CARBS = ['carbs', 'carbohidratos', 'hidratos', 'carbs_g', 'carbohydrates', 'hc'];

/** Normaliza el momento de la comida, en español o inglés. */
export function normSlot(v) {
  const t = norm(v);
  if (!t) return null;
  if (MEAL_SLOTS[t]) return t;
  if (/desayun|breakfast/.test(t)) return 'desayuno';
  if (/almuer|lunch|mediodia/.test(t)) return 'almuerzo';
  if (/merien|tarde|afternoon/.test(t)) return 'merienda';
  if (/cena|dinner|noche/.test(t)) return 'cena';
  if (/snack|colaci|picot|postre/.test(t)) return 'snack';
  return null;
}

const TYPE_ALIASES = { workout: 'workout', entrenamiento: 'workout', training: 'workout', meal: 'meal', comida: 'meal', food: 'meal', bodyweight: 'bodyweight', peso: 'bodyweight', weight: 'bodyweight', pesaje: 'bodyweight' };

/**
 * Lleva cualquier forma razonable de respuesta a una lista de registros con `type`:
 * {workouts, meals, bodyweights} (la pedida), {entries:[…]} (la anterior) o listas en español.
 * Las comidas con sub-elementos (items/foods/alimentos) se abren en una por elemento.
 */
function flattenEntries(obj) {
  const out = [];
  const add = (type, list) => { if (Array.isArray(list)) for (const e of list) if (e && typeof e === 'object') out.push({ ...e, type }); };
  if (Array.isArray(obj.entries)) for (const e of obj.entries) if (e && typeof e === 'object') out.push({ ...e, type: TYPE_ALIASES[norm(e.type)] || e.type });
  add('workout', obj.workouts || obj.entrenamientos);
  add('meal', obj.meals || obj.comidas);
  add('bodyweight', obj.bodyweights || obj.bodyweight || obj.pesajes || obj.pesos);
  const res = [];
  for (const e of out) {
    const sub = e.type === 'meal' && (e.items || e.foods || e.alimentos);
    if (Array.isArray(sub) && sub.length) {
      for (const it of sub) if (it && typeof it === 'object') res.push({ date: e.date, time: e.time, slot: e.slot || e.name, ...it, type: 'meal' });
    } else res.push(e);
  }
  return res;
}

/**
 * Valida y normaliza la respuesta. ctx: { exercises, foods, templates, refDate }.
 * Devuelve { entries, warnings, questions }. Cada entry tiene `type` y sus campos ya limpios.
 * Los ejercicios que no existen vienen con exerciseId: null, isNew: true (se crean recién al confirmar).
 */
export function parseAIResponse(text, { exercises = [], foods = [], templates = [], refDate }) {
  const raw = typeof text === 'string' ? parseJSONLoose(text) : text;
  const obj = Array.isArray(raw) ? { entries: raw } : raw;
  if (!obj || typeof obj !== 'object') throw new AIError('formato', 'La respuesta de Gemini no tiene el formato esperado.');
  const list = flattenEntries(obj);
  if (!list.length && !['entries', 'workouts', 'meals', 'bodyweights'].some((k) => Array.isArray(obj[k]))) {
    throw new AIError('formato', 'La respuesta de Gemini no tiene el formato esperado.');
  }
  const warnings = [];
  const entries = [];
  const fixDate = (d, label) => {
    if (!isValidDateKey(d)) {
      warnings.push(`${label}: fecha no válida, puse la del texto (${refDate}).`);
      return refDate;
    }
    if (d > refDate) {
      warnings.push(`${label}: la fecha ${d} es futura, puse ${refDate}.`);
      return refDate;
    }
    if (daysBetween(d, refDate) > 366) warnings.push(`${label}: la fecha ${d} es de hace más de un año, revisala.`);
    return d;
  };

  for (const e of list) {
    if (e.type === 'workout') {
      const tpl = templates.find((t) => t.id === e.templateId) || null;
      const name = String(e.name || tpl?.name || 'Entrenamiento').trim().slice(0, 60);
      const byKey = new Map();
      for (const it of Array.isArray(e.exercises) ? e.exercises : []) {
        const known = matchExercise(it || {}, exercises);
        const sets = (Array.isArray(it?.sets) ? it.sets : [])
          .map((s) => ({ weight: numOr(s?.weight, 0), reps: Math.round(numOr(s?.reps, 0)) }))
          .filter((s) => s.weight >= 0 && s.weight <= 500 && s.reps >= 1 && s.reps <= 100);
        const label = known?.name || String(it?.name || '').trim();
        if (!label) continue;
        if (!sets.length) {
          warnings.push(`${label}: sin series válidas, lo dejé afuera.`);
          continue;
        }
        const key = known ? known.id : 'new:' + norm(label);
        if (byKey.has(key)) byKey.get(key).sets.push(...sets);
        else byKey.set(key, known
          ? { exerciseId: known.id, name: known.name, isNew: false, sets }
          : { exerciseId: null, name: label.charAt(0).toUpperCase() + label.slice(1), muscle: MUSCLES[it.muscle] ? it.muscle : 'otro', isNew: true, sets });
      }
      const exs = [...byKey.values()];
      if (!exs.length) {
        warnings.push(`${name}: no encontré ejercicios con series, lo dejé afuera.`);
        continue;
      }
      entries.push({ type: 'workout', date: fixDate(e.date, name), name, templateId: tpl?.id || null, note: String(e.note || '').trim(), exercises: exs });
    } else if (e.type === 'meal') {
      const food = foods.find((f) => f.id === e.foodId) || null;
      const qty = numOr(e.qty);
      const pos = (v) => { const x = numOr(v); return x != null && x >= 0 ? Math.round(x * 10) / 10 : null; };
      let m = normalizeMacros({ kcal: pos(pick(e, KCAL)), protein: pos(pick(e, PROT)), fat: pos(pick(e, FAT)), carbs: pos(pick(e, CARBS)) });
      if (food && m.kcal == null && m.protein == null) m = { ...scaleFood(food, qty > 0 ? qty : 1), kcalEstimated: false };
      const rawTime = String(e.time || '').trim().padStart(5, '0');
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : null;
      const name = String(pick(e, ['name', 'nombre', 'food', 'descripcion', 'description']) || food?.name || 'Comida').trim().slice(0, 80);
      const portion = String(pick(e, ['portion', 'porcion', 'porción', 'cantidad', 'quantity']) || '').trim().slice(0, 120);
      const bad = (m.kcal != null && m.kcal > 10000) || ['protein', 'fat', 'carbs'].some((k) => m[k] != null && m[k] > 1000);
      if (bad) warnings.push(`${name}: valores fuera de rango, revisalos.`);
      if (m.kcal == null) warnings.push(`${name}: Gemini no estimó las calorías, completalas o volvé a interpretar.`);
      entries.push({
        type: 'meal',
        date: fixDate(e.date, name),
        time,
        slot: normSlot(e.slot) || slotForTime(time || '13:00'),
        name,
        portion,
        foodId: food?.id || null,
        qty: food && qty > 0 ? qty : null,
        kcal: m.kcal, protein: m.protein, fat: m.fat, carbs: m.carbs,
      });
    } else if (e.type === 'bodyweight') {
      const kg = numOr(pick(e, ['kg', 'weight', 'peso']));
      if (!(kg > 20 && kg < 400)) {
        warnings.push(`Peso corporal: "${e.kg}" no parece válido, lo dejé afuera.`);
        continue;
      }
      entries.push({ type: 'bodyweight', date: fixDate(e.date, 'Peso corporal'), kg: Math.round(kg * 10) / 10 });
    }
  }
  const questions = (Array.isArray(obj.questions) ? obj.questions : []).filter((q) => typeof q === 'string' && q.trim()).slice(0, 5);
  if (!entries.length && !questions.length) throw new AIError('vacio', 'No encontré nada para registrar en el texto.');
  return { entries, warnings, questions };
}

/** Todo junto: arma el pedido con el contexto, llama y valida. Si el modelo ya no existe, elige otro disponible. */
export async function interpretText(text, { all, refDate, refTime, config, fetchImpl } = {}) {
  const saveModel = !config; // con la configuración del teléfono, el modelo elegido queda guardado
  config = config || getAIConfig();
  const context = buildContext({ ...all, refDate });
  const ask = (model) => callGemini({
    key: config.key,
    model,
    system: SYSTEM_PROMPT + '\n\nDATOS DEL USUARIO:\n' + context,
    user: buildUserMessage(text, refDate, refTime),
    fetchImpl,
  });
  let model = config.model;
  let out;
  try {
    out = await ask(model);
  } catch (err) {
    if (err?.code !== 'modelo') throw err;
    const alt = pickModel(await listModels(config.key, fetchImpl));
    if (!alt || alt === model) throw err;
    model = alt;
    out = await ask(model);
    if (saveModel) setAIConfig({ model });
  }
  const res = parseAIResponse(out, { exercises: all.exercises, foods: all.foods, templates: all.templates, refDate });
  return { ...res, model, raw: String(out).slice(0, 20000) };
}
