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

// ---------- rutinas del usuario (migración v4) ----------
// Ejercicios que usan sus rutinas. `rename: true` = cambia el nombre de uno que ya existe con ese id.
// Si ya hay un ejercicio con el mismo nombre o alias (por ejemplo creado con palabras), se usa ese.
export const ROUTINE_EXERCISES = [
  // Piernas
  ex('sentadilla-banco', 'Sentadilla al banco', 'cuadriceps', { aliases: ['sentadilla al banco bajito', 'sentadillas al banco', 'box squat'], restSec: 150 }),
  ex('peso-muerto-rumano', 'Peso muerto rumano', 'isquios', { aliases: ['rumano', 'pmr', 'rdl'], restSec: 120 }),
  ex('hip-thrust', 'Hip thrust', 'gluteos', { aliases: ['hipthrust', 'empuje de cadera'], restSec: 120 }),
  ex('sentadilla-maquina', 'Sentadilla en máquina', 'cuadriceps', { increment: 5, aliases: ['máquina de sentadillas', 'maquina de sentadilla', 'hack squat', 'sentadilla hack'], restSec: 150 }),
  ex('curl-femoral', 'Curl femoral', 'isquios', { aliases: ['femorales', 'leg curl'] }),
  ex('extension-cuadriceps', 'Extensión de cuádriceps', 'cuadriceps', { aliases: ['sillón de cuádriceps', 'extensiones', 'leg extension'] }),
  // Push
  ex('press-banca', 'Press de banca', 'pecho', { aliases: ['banca', 'press plano', 'pecho plano'], restSec: 120 }),
  ex('press-inclinado-mancuernas', 'Press inclinado con mancuernas 30°', 'pecho', { rename: true, aliases: ['inclinado', 'press inclinado', 'pecho inclinado', 'pecho inclinado mancuernas'] }),
  ex('press-militar', 'Press militar con mancuernas', 'hombros', { rename: true, aliases: ['militar', 'press de hombros', 'press militar'], restSec: 120 }),
  ex('lagartijas-profundas', 'Lagartijas profundas', 'pecho', { kind: 'bodyweight', aliases: ['lagartijas', 'flexiones profundas', 'flexiones', 'deficit push ups'] }),
  ex('fondos', 'Fondos', 'triceps', { kind: 'bodyweight', aliases: ['fondos en paralelas', 'dips'] }),
  ex('elevaciones-laterales', 'Elevaciones laterales', 'hombros', { increment: 1, aliases: ['laterales', 'vuelos laterales', 'lat raise'] }),
  ex('triceps-polea-sobre-cabeza', 'Extensión de tríceps sobre la cabeza en polea', 'triceps', { aliases: ['cable overhead tricep', 'overhead tricep', 'tríceps sobre la cabeza', 'triceps overhead'] }),
  // Espalda
  ex('chinup-un-brazo', 'Chin-up a un brazo', 'espalda', { kind: 'bodyweight', aliases: ['chinup a un brazo', 'chin up a un brazo', 'dominada a un brazo'], restSec: 120 }),
  ex('dominadas', 'Dominadas', 'espalda', { kind: 'bodyweight', aliases: ['dominada', 'pull ups', 'pullups', 'pullups con peso', 'dominadas con peso'], restSec: 120 }),
  ex('remo-maquina', 'Remo en máquina', 'espalda', { increment: 5, aliases: ['rows con máquina', 'rows con maquina', 'remo sentado en máquina'] }),
  ex('jalon-pecho', 'Jalón al pecho', 'espalda', { aliases: ['jalón', 'polea al pecho', 'lat pulldown', 'lat pulldown máquina'] }),
  ex('remo-un-brazo-45', 'Remo a un brazo en banco 45°', 'espalda', { aliases: ['single arm row', 'single arm row 45', 'remo a un brazo'] }),
  ex('encogimientos', 'Encogimientos de hombros', 'espalda', { aliases: ['shrugs', 'shrug', 'encogimientos', 'trapecio'] }),
  ex('curl-martillo', 'Curl martillo', 'biceps', { increment: 1, aliases: ['martillo', 'bicep curl martillo', 'curl de bíceps martillo'] }),
  ex('curl-barra', 'Curl de bíceps', 'biceps', { rename: true, aliases: ['curl', 'curl de bíceps', 'curl normal', 'bicep curl', 'curl con barra'] }),
];

// Rutinas: 3 series cada ejercicio. Las reps solo se usan la primera vez; después se precarga lo de la última vez.
const routine = (...ids) => ids.map((id) => ({ exerciseId: 'ex-' + id, sets: 3, reps: 10 }));
export const ROUTINE_TEMPLATES = [
  { id: 'tpl-push', name: 'Push', order: 0, items: routine('press-banca', 'press-inclinado-mancuernas', 'press-militar', 'lagartijas-profundas', 'fondos', 'elevaciones-laterales', 'triceps-polea-sobre-cabeza') },
  { id: 'tpl-pull', name: 'Espalda', order: 1, items: routine('chinup-un-brazo', 'dominadas', 'remo-maquina', 'jalon-pecho', 'remo-un-brazo-45', 'encogimientos', 'curl-martillo', 'curl-barra') },
  { id: 'tpl-legs', name: 'Piernas 1', order: 2, items: routine('sentadilla-banco', 'peso-muerto-rumano', 'hip-thrust', 'curl-femoral', 'extension-cuadriceps') },
  { id: 'tpl-legs-2', name: 'Piernas 2', order: 3, items: routine('sentadilla-banco', 'peso-muerto-rumano', 'sentadilla-maquina', 'curl-femoral', 'extension-cuadriceps') },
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
