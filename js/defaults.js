// Datos por defecto. Los ids son fijos a propósito: así los backups y la IA coinciden.

export const MUSCLES = {
  pecho: 'Pecho',
  espalda: 'Espalda',
  hombros: 'Hombros',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  cuadriceps: 'Cuádriceps',
  isquios: 'Isquiotibiales',
  gluteos: 'Glúteos',
  gemelos: 'Gemelos',
  core: 'Core',
  otro: 'Otro',
};

const ex = (id, name, muscle, opts = {}) => ({
  id: 'ex-' + id,
  name,
  muscle,
  kind: 'weight',
  increment: 2.5,
  restSec: null,
  aliases: [],
  archived: false,
  ...opts,
});

export const DEFAULT_EXERCISES = [
  // Push
  ex('press-banca', 'Press de banca', 'pecho', { aliases: ['banca', 'press plano', 'pecho plano'], restSec: 120 }),
  ex('press-inclinado-mancuernas', 'Press inclinado con mancuernas', 'pecho', { aliases: ['inclinado', 'press inclinado'] }),
  ex('press-militar', 'Press militar', 'hombros', { aliases: ['militar', 'press de hombros'], restSec: 120 }),
  ex('elevaciones-laterales', 'Elevaciones laterales', 'hombros', { increment: 1, aliases: ['laterales', 'vuelos laterales'] }),
  ex('extension-triceps-polea', 'Extensión de tríceps en polea', 'triceps', { aliases: ['tríceps en polea', 'pushdown'] }),
  ex('fondos', 'Fondos', 'triceps', { kind: 'bodyweight', aliases: ['fondos en paralelas', 'dips'] }),
  // Pull
  ex('dominadas', 'Dominadas', 'espalda', { kind: 'bodyweight', aliases: ['dominada', 'pull ups'], restSec: 120 }),
  ex('remo-barra', 'Remo con barra', 'espalda', { aliases: ['remo'], restSec: 120 }),
  ex('jalon-pecho', 'Jalón al pecho', 'espalda', { aliases: ['jalón', 'polea al pecho'] }),
  ex('face-pull', 'Face pull', 'hombros', { aliases: ['facepull'] }),
  ex('curl-barra', 'Curl de bíceps con barra', 'biceps', { aliases: ['curl', 'curl de bíceps'] }),
  ex('curl-martillo', 'Curl martillo', 'biceps', { increment: 1, aliases: ['martillo'] }),
  // Legs
  ex('sentadilla', 'Sentadilla', 'cuadriceps', { aliases: ['sentadillas', 'squat'], restSec: 150 }),
  ex('peso-muerto-rumano', 'Peso muerto rumano', 'isquios', { aliases: ['rumano', 'pmr'], restSec: 120 }),
  ex('prensa', 'Prensa', 'cuadriceps', { increment: 5, aliases: ['prensa de piernas'] }),
  ex('curl-femoral', 'Curl femoral', 'isquios', { aliases: ['femorales'] }),
  ex('extension-cuadriceps', 'Extensión de cuádriceps', 'cuadriceps', { aliases: ['sillón de cuádriceps', 'extensiones'] }),
  ex('gemelos', 'Elevación de gemelos', 'gemelos', { aliases: ['gemelos', 'pantorrillas'] }),
];

const items = (...ids) => ids.map((id) => ({ exerciseId: 'ex-' + id, sets: 3, reps: 10 }));

export const DEFAULT_TEMPLATES = [
  { id: 'tpl-push', name: 'Push', order: 0, items: items('press-banca', 'press-inclinado-mancuernas', 'press-militar', 'elevaciones-laterales', 'extension-triceps-polea') },
  { id: 'tpl-pull', name: 'Pull', order: 1, items: items('dominadas', 'remo-barra', 'jalon-pecho', 'face-pull', 'curl-barra') },
  { id: 'tpl-legs', name: 'Legs', order: 2, items: items('sentadilla', 'peso-muerto-rumano', 'prensa', 'curl-femoral', 'gemelos') },
];

export const MEAL_SLOTS = {
  desayuno: 'Desayuno',
  almuerzo: 'Almuerzo',
  merienda: 'Merienda',
  cena: 'Cena',
  snack: 'Snack',
};

// Comidas frecuentes de ejemplo (valores aproximados por porción; se pueden editar o borrar).
const food = (id, name, portion, kcal, protein, fat, carbs, order) => ({ id: 'food-' + id, name, portion, kcal, protein, fat, carbs, order, uses: 0, lastUsedAt: null, aliases: [] });
export const DEFAULT_FOODS = [
  food('huevos', 'Huevos', '2 unidades', 144, 12.6, 9.6, 0.8, 0),
  food('pollo', 'Pechuga de pollo', '150 g cocida', 248, 46.5, 5.4, 0, 1),
  food('arroz', 'Arroz blanco', '1 taza cocido', 205, 4.3, 0.4, 44.5, 2),
  food('yogur-griego', 'Yogur griego descremado', '170 g', 100, 17.3, 0.7, 6.1, 3),
  food('banana', 'Banana', '1 mediana', 105, 1.3, 0.4, 27, 4),
  food('whey', 'Proteína en polvo', '1 scoop (30 g)', 120, 24, 1.5, 3, 5),
];

export const DEFAULT_SETTINGS = {
  restSec: 90,
  defaultIncrement: 2.5,
  backupReminderDays: 21,
  proteinTarget: null, // g por día (opcional)
  kcalTarget: null, // kcal por día (opcional)
};
