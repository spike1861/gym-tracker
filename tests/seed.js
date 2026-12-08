// SOLO DESARROLLO: genera datos de ejemplo realistas (con pausas e irregularidad).
// Uso en la consola de la app: (await import('/tests/seed.js')).seedDemo()
import * as db from '../js/db.js';
import { addDays, today, uid } from '../js/util.js';
import { DEFAULT_TEMPLATES } from '../js/defaults.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const START = { 'ex-press-banca': 50, 'ex-press-inclinado-mancuernas': 18, 'ex-press-militar': 30, 'ex-elevaciones-laterales': 7, 'ex-extension-triceps-polea': 20,
  'ex-dominadas': 0, 'ex-remo-barra': 40, 'ex-jalon-pecho': 45, 'ex-face-pull': 15, 'ex-curl-barra': 20,
  'ex-sentadilla': 60, 'ex-peso-muerto-rumano': 60, 'ex-prensa': 100, 'ex-curl-femoral': 30, 'ex-gemelos': 50 };

export async function seedDemo({ days = 150, seed = 7 } = {}) {
  const rand = rng(seed);
  const end = today();
  const sessions = [], sets = [], bodyweight = [], meals = [];
  const level = { ...START };
  const incOf = (id) => (id.includes('laterales') ? 1 : id.includes('prensa') ? 5 : 2.5);
  let t = 0;
  for (let d = days; d >= 1; d--) {
    const date = addDays(end, -d);
    const inBreak = d < 70 && d > 48; // pausa de ~3 semanas
    if (!inBreak && rand() < 0.42) {
      const tpl = DEFAULT_TEMPLATES[t++ % 3];
      const s = { id: uid(), date, name: tpl.name, templateId: tpl.id, status: 'done', startedAt: date + 'T18:30:00.000Z', endedAt: date + 'T19:40:00.000Z', note: '', source: 'manual', exerciseIds: [] };
      for (const it of tpl.items) {
        s.exerciseIds.push(it.exerciseId);
        if (rand() < 0.3) level[it.exerciseId] += incOf(it.exerciseId);
        for (let i = 0; i < 3; i++) {
          sets.push({ id: uid(), sessionId: s.id, exerciseId: it.exerciseId, order: i, weight: level[it.exerciseId], reps: Math.max(5, 10 - i - Math.floor(rand() * 2)), done: true, doneAt: s.startedAt });
        }
      }
      sessions.push(s);
    }
    if (d === 49) for (const k in level) level[k] = Math.max(0, level[k] - incOf(k) * 2); // vuelve más flojo
    // Comidas: algunos días sí, otros no (registro irregular); ~2400 kcal y ~140 g de proteína.
    if (d < 110 && !inBreak && rand() < 0.6) {
      const slots = [['desayuno', '08:30', 0.22], ['almuerzo', '13:15', 0.33], ['merienda', '17:30', 0.15], ['cena', '21:00', 0.3]];
      const dayK = 2400 + (rand() - 0.5) * 500, dayP = 140 + (rand() - 0.5) * 50;
      for (const [slot, time, f] of slots) {
        const kcal = Math.round(dayK * f), protein = Math.round(dayP * f * 10) / 10;
        const fat = Math.round(kcal * 0.3 / 9 * 10) / 10;
        meals.push({ id: uid(), date, time, slot, name: { desayuno: 'Tostadas y huevos', almuerzo: 'Pollo con arroz', merienda: 'Yogur con banana', cena: 'Carne con ensalada' }[slot], kcal, protein, fat, carbs: Math.max(0, Math.round((kcal - 4 * protein - 9 * fat) / 4 * 10) / 10), qty: null, foodId: null, source: 'manual', rawText: null, note: '' });
      }
    }
    if (rand() < 0.15) bodyweight.push({ id: uid(), date, time: '08:00', kg: Math.round((80 - (days - d) * 0.012 + (rand() - 0.5) * 1.2) * 10) / 10, note: '' });
  }
  const stamp = (r) => ({ ...r, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await db.writeStores({ sessions: sessions.map(stamp), sets: sets.map(stamp), bodyweight: bodyweight.map(stamp), meals: meals.map(stamp) }, { clear: false });
  return { sessions: sessions.length, sets: sets.length, bodyweight: bodyweight.length, meals: meals.length };
}
