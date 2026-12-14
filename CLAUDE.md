# Gym Tracker — decisiones del proyecto

PWA personal para seguir el progreso en el gimnasio. Un solo usuario, iPhone, instalada
con "Agregar a inicio" desde Safari. Interfaz en español rioplatense, kilos, coma decimal.

## Principios (no negociables)
- **Sin culpa:** nada de rachas, "llevás X días sin entrenar", ni avisos de inactividad.
  Un día sin datos es un hueco, no un cero (en gráficas: huecos, no ceros).
- **La IA es opcional:** todo funciona sin Gemini (registro manual, gráficas, proyección,
  comidas, backup). Si no hay clave, no hay red o la API falla, el texto queda guardado
  como "pendiente". Nunca se guarda nada que venga de la IA sin confirmación.
- **Nunca borrar datos sin confirmación.** Todo registro se puede editar.
- **Offline primero:** todo se guarda en el teléfono (IndexedDB). Sin servidor propio.

## Stack
- HTML + CSS + JavaScript puro con módulos ES. **Sin build, sin npm, sin framework.**
  Se edita y se recarga. GitHub Pages lo sirve tal cual.
- IndexedDB con wrapper propio (`js/db.js`), migraciones versionadas.
- Service worker (`sw.js`) cache-first con caché versionada.
- ECharts vendorizado en `vendor/` (etapa 2), sin CDN para que funcione offline.
- Gemini por REST directo desde el navegador (etapa 5), clave guardada solo en el teléfono.
- Tests en el navegador: `tests/index.html` (runner mínimo propio, no hace falta Node).

## Estructura
```
index.html  manifest.webmanifest  sw.js
css/app.css                 estilos (look iOS oscuro)
js/app.js                   arranque, router por hash, tab bar, service worker
js/router.js                go(), ruta actual
js/version.js               APP_VERSION (subir junto con sw.js)
js/views/shared.js          empezar entrenamiento, peso, selector/editor de ejercicios
js/views/backup-ui.js       flujos de exportar/importar/copias
js/db.js                    IndexedDB, MIGRATIONS, snapshots de seguridad, export
js/data.js                  operaciones de dominio (sesiones, series, ajustes)
js/calc.js                  cálculos puros: 1RM, volumen, última vez, resúmenes, regresión lineal
js/stats.js                 series temporales para gráficas: rangos, semanas, tendencia, récords
js/nutrition.js             macros, totales por día, series de nutrición, mantenimiento estimado
js/ai.js                    Gemini (opcional): config, contexto, llamada, validación de la respuesta
js/projection.js            proyección del 1RM (curva saturante + rango), bloques/pausas, peso para retomar
js/charts.js                ECharts: carga diferida, tema y constructores de cada gráfica; sparklines SVG
js/backup.js                validar/combinar/migrar backups, CSV, compartir
js/defaults.js              ejercicios, plantillas y ajustes por defecto
js/ui.js                    íconos, alertas, hojas, action sheets, toasts
js/timer.js                 temporizador de descanso
js/util.js                  fechas (claves YYYY-MM-DD locales), formato es-AR
js/views/*.js               una vista por pantalla (meals.js = Comidas y Frecuentes, ai.js = escribir/dictar, revisar, Textos)
tests/                      runner + *.test.js; tests/seed.js genera datos de ejemplo (solo desarrollo)
vendor/echarts.min.js       ECharts 6.1.0 (Apache 2.0), se carga solo al abrir Progreso
tools/serve.py              servidor de desarrollo en la red local (sin caché)
tools/make_icons.py         genera los PNG de íconos (Python puro)
```

## Modelo de datos (IndexedDB `gym-tracker`)
- `exercises` {id, name, muscle, kind: 'weight'|'bodyweight', increment, restSec, aliases[], archived}
  - Los ejercicios por defecto tienen ids fijos (`ex-press-banca`) para que backups e IA coincidan.
- `templates` {id, name, order, items: [{exerciseId, sets, reps}]}
  - Rutinas del usuario (migración v4, `ROUTINE_*` en defaults.js, `applyRoutines` en db.js): Push, Espalda,
    Piernas 1 y Piernas 2 (Espalda con shrugs desde v5; 3 series por ejercicio; las reps solo valen la primera vez). Reusan los ids de las
    plantillas de ejemplo (`tpl-push`, `tpl-pull`, `tpl-legs`) + `tpl-legs-2`.
- `sessions` {id, date 'YYYY-MM-DD', name, templateId, status: 'active'|'done', startedAt, endedAt,
  note, source: 'manual'|'ai', exerciseIds[] (orden)}
- `sets` {id, sessionId, exerciseId, order, weight (kg; en peso corporal = lastre), reps, done, doneAt}
  - Las series sin marcar (`done:false`) son el plan precargado. **Todos los cálculos usan solo `done`.**
  - Al terminar un entrenamiento se descartan las series sin marcar (se avisa).
- `bodyweight` {id, date, time, kg, note}
- `meals` {id, date, time, slot: desayuno|almuerzo|merienda|cena|snack, name, kcal, protein, fat, carbs,
  qty (porciones si viene de una frecuente), foodId, source: 'manual'|'ai', rawText, note} (índice `date`)
  - Los valores se guardan **ya multiplicados** por las porciones. Lo que no se cargó queda `null` (no 0).
  - Si faltan las kcal y hay macros, se calculan 4/4/9 al guardar.
  - Borrar una frecuente no cambia las comidas ya registradas.
- `foods` (comidas frecuentes) {id, name, portion, kcal, protein, fat, carbs (por porción), order, uses, lastUsedAt, aliases[]}
  - Las de ejemplo tienen ids fijos (`food-huevos`). En Comidas se ordenan por uso reciente (`rankFoods`: último
    toque o última comida con ese id o nombre), pero el orden queda fijo mientras estás en la pantalla.
  - **Sugeridas** (`learnedFoods`): comidas sin frecuente cargadas en ≥2 días distintos en 60 días, con los valores
    de la última vez. Aparecen en la grilla; al usarlas o tocar "Guardar" se crean como frecuente. "Ocultar" las
    guarda en `settings.hiddenLearned` (nombres normalizados).
- `inputs` (textos originales) {id, text, createdAt, status: 'pending'|'saved'|'manual'|'discarded', error,
  draft (borrador de la IA sin confirmar), savedRefs[{store,id}], model, rawResponse}. Las sesiones creadas desde un texto
  llevan `source:'ai'` e `inputId`; las comidas `source:'ai'` y `rawText`.
- `meta` {key, value}: `settings` (incluye `proteinTarget`, `kcalTarget`, null = sin objetivo), `lastBackupAt`, `backupSnoozeUntil`.
- Todos los registros llevan `createdAt` / `updatedAt` (ISO). `updatedAt` decide al combinar backups.
- Fechas de entrenamiento = clave local `YYYY-MM-DD` (no timestamps), así "ayer" es inequívoco.

## Cálculos
- 1RM estimado: Epley `peso × (1 + reps/30)`; 1 rep = peso; más de 15 reps → no se estima.
- Carga efectiva: con peso = kg; peso corporal = último peso corporal registrado + lastre
  (si no hay peso corporal registrado → no se calcula 1RM/volumen para ese ejercicio).
- Volumen = carga efectiva × reps, sumado por series hechas.

## Comidas (etapa 3)
- Pestañas: Inicio · Entrenar · Comidas · Progreso · Historial. Ajustes se abre con el engranaje de Inicio.
- Un toque en una frecuente la suma (con "Deshacer" en el toast). "Otra comida" abre la hoja completa,
  sugiere frecuentes mientras escribís y permite "Guardar como frecuente".
- Objetivos diarios opcionales (proteína/kcal): solo una referencia gris, sin colores de "bien/mal".
- Progreso → Nutrición: proteína y calorías por día (promedio semanal si el rango supera 120 días),
  "Calorías y peso" como dos gráficas apiladas con el mismo eje X (nunca doble eje Y).
- **Mantenimiento estimado** (últimas 8 semanas): promedio de kcal de los días registrados − pendiente de una
  regresión lineal de todos los pesajes × 7700. No se hace semana a semana porque con pesajes esporádicos
  el ruido (agua, sal) domina. Rango = error de la pendiente + error del promedio. Hace falta ≥10 días con
  comidas y ≥3 pesajes que cubran ≥14 días; confianza baja/media/alta según cantidad de datos.

## Proyección (etapa 4)
- Modelo: `e1RM = a + b·ln(1 + t/s)` por mínimos cuadrados, t = días reales desde el inicio del bloque
  (sube y se aplana; sesiones irregulares no la deforman). s ∈ {7,14,30,60,120} elegida por mejor ajuste
  si hay ≥6 sesiones; si no, s = 30 fija (no sobreajustar). Un punto por día (el mejor 1RM).
- **Bloques:** más de 28 días sin hacer el ejercicio = pausa → la proyección usa solo el bloque actual.
- Rango probable = intervalo de predicción del 80% (t de Student) a 4 y 8 semanas desde hoy; se dibuja
  como banda con línea punteada central y "hoy" en la gráfica de 1RM del detalle del ejercicio.
- Sin proyección si: <4 sesiones o <14 días en el bloque ("few", se dice cuántas faltan) o si la última vez
  fue hace >28 días ("paused": se muestra el peso para retomar).
- Confianza por ancho relativo del rango a 8 semanas: ≤5% alta, ≤10% media, si no baja; <5 sesiones = baja,
  <6 = como mucho media. Una frase en lenguaje llano; la etiqueta es gris (sin semáforo).
- **Retomar:** factor por días sin hacerlo (≤21: 100%, ≤42: 95%, ≤90: 90%, ≤180: 85%, más: 80%) × cada serie
  de la última vez, redondeado al salto del ejercicio más cercano. En Entrenar aparece como aviso con
  "Usar" (no cambia nada solo); deja de aparecer si ya bajaste el peso. Es una regla práctica, no un modelo.

## Registro con IA (etapa 5) — opcional
- Clave y modelo de Gemini en **localStorage** (`gym.ai`), solo en el teléfono, **nunca en backups**.
  Modelo por defecto `gemini-flash-latest` (alias del último flash). Si el modelo da 404, `pickModel` elige uno
  disponible (`models` de la API) y queda guardado. Claves `AIza…` y `AQ.…` sirven las dos.
- Flujo: "Contalo con palabras" (Inicio, Entrenar, Comidas, Textos) → el texto se guarda **primero** en
  `inputs` como pendiente → si hay clave, `#/ia/:id` llama a Gemini → revisión editable → solo al tocar
  "Guardar" se crean sesiones/series/comidas/pesajes (y ejercicios nuevos). Sin clave, sin red o con error:
  queda pendiente (con el motivo) para reintentar, editar, marcar "Ya lo cargué a mano" o borrar.
- Dictado: Web Speech API si existe (es-AR); si no, el micrófono del teclado de iOS.
- Llamada REST `generateContent` con la clave en el header `x-goog-api-key` (nunca en la URL),
  `responseMimeType: application/json` + `responseSchema` (si el modelo no acepta el esquema, reintenta sin él).
- Contexto que se manda: ejercicios (id, nombre, salto, alias), plantillas, últimos 15 entrenamientos con
  series, frecuentes, comidas de los últimos 21 días (máx. 150) y último peso. **Fecha de referencia = cuando se escribió el texto** (un pendiente
  procesado días después entiende "ayer" bien).
- Respuesta pedida: `{workouts, meals, bodyweights, questions}` (cada lista exige sus campos; cada comida exige
  slot, porción supuesta, kcal y macros). **Una comida por plato**, siempre estimada (el usuario no pesa nada).
  El parser también acepta el formato viejo `{entries}`, sub-listas `items` y nombres de campo en español/inglés.
  La respuesta cruda queda en `inputs.rawResponse` para diagnosticar.
- `parseAIResponse` valida todo (fechas no futuras, series en rango, ejercicios por id/nombre/alias sin
  tildes, nuevos marcados, comidas con kcal 4/4/9 o frecuente × porciones, peso 20–400) y devuelve avisos.

## Gráficas (etapa 2)
- ECharts vendorizado, cargado recién al abrir Progreso (no frena el arranque). Inicio usa sparklines SVG.
- Reglas: un solo eje Y (nunca doble eje), colores por entidad en orden fijo (paleta de 8 validada para
  daltonismo sobre #1c1c1e, en `C.series`), líneas 2px, puntos 8px con anillo, barras ≤24px con punta
  redondeada, leyendas HTML, "Ver datos" con tabla, tooltip arriba del gráfico siguiendo el dedo.
- **Huecos, no ceros:** las líneas se cortan si pasan más de 28 días entre sesiones (`withGaps`);
  las semanas sin datos quedan vacías; la tendencia de peso se reinicia tras 30 días sin pesajes.
- Volumen semanal en 8 grupos (`MUSCLE_BUCKETS`): Pecho, Espalda, Hombros, Bíceps, Tríceps,
  Cuádriceps, Femoral y glúteos, Otros.
- Tendencia de peso corporal: promedio móvil exponencial por tiempo (vida media 7 días), sirve con pesajes irregulares.
- Récord = sesión cuyo mejor 1RM estimado supera todos los anteriores (la primera vez es referencia).
- Rango (4 sem / 3 meses / 1 año / Todo) se guarda en localStorage (`gym.range`) y aplica a todo Progreso.
- Datos de ejemplo para desarrollo: en la consola `(await import('/tests/seed.js')).seedDemo()`.

## Migraciones (cómo agregar cosas sin perder datos)
1. Agregar un objeto al final de `MIGRATIONS` en `js/db.js` con `version` = anterior + 1.
2. `schema(db, tx)`: crear stores/índices nuevos. `stores`: lista de stores nuevos.
3. `transform: { store: record => record }` para cambiar registros existentes
   (devolver `null` borra el registro). **Se aplica también al importar backups viejos.**
   `seed: { store: (now) => [registros] }` para datos iniciales de un store nuevo: `schema` los escribe y
   al importar un backup anterior que no tiene ese store se agregan con fecha antigua (no pisan al combinar).
   `async data(tx)`: cambios de datos que necesitan leer lo que hay (ej. v4 rutinas, v5 shrugs). Corren **uno
   después del otro** dentro de la transacción de la actualización (si no, uno lee antes de que el anterior
   escriba); si alguno falla se aborta todo. No se aplican al importar backups viejos.
4. Antes de migrar se guarda una copia automática en la base `gym-tracker-safety`
   (se ven en Ajustes → Copias automáticas, se pueden exportar o restaurar).
5. Agregar un test en `tests/db.test.js`.

## Service worker
- Cache-first. **Al publicar cambios, subir `VERSION` en `sw.js` y `APP_VERSION` en `js/version.js`**,
  y agregar a `ASSETS` cualquier archivo nuevo. La app muestra "Hay una versión nueva".
- No se registra en `localhost` (para no pelear con la caché al desarrollar); `?sw=1` lo fuerza.
- iOS solo permite service worker y almacenamiento persistente con **https**
  (GitHub Pages sí; el servidor de red local por http no).

## Backup
- Exportar JSON completo (`{app:'gym-tracker', schemaVersion, exportedAt, stores}`) con
  `navigator.share` (hoja de compartir → Guardar en Archivos → iCloud Drive). Es en dos toques
  porque iOS exige que `share()` salga directo de un toque.
- Importar: validar → "Combinar" (por id, gana `updatedAt` más nuevo, no borra nada) o
  "Reemplazar todo" (doble confirmación). Siempre se guarda una copia automática antes.
- CSV: `series.csv`, `peso.csv` y `comidas.csv` si hay comidas (UTF-8 con BOM, separador coma, punto decimal).
- Recordatorio discreto en Inicio si pasaron `backupReminderDays` (21) desde el último backup
  y hubo cambios. Se puede posponer.

## Desarrollo
- Servidor: `python3 tools/serve.py` → http://localhost:8000 y la IP de la red local para el iPhone.
- Tests: abrir http://localhost:8000/tests/ (el título de la pestaña dice PASS/FAIL).
- Revisar siempre en tamaño iPhone (390×844) antes de entregar.
- Íconos: `python3 tools/make_icons.py`.

## Publicar
- GitHub Pages desde `main` (raíz): https://spike1861.github.io/gym-tracker/ — repo `spike1861/gym-tracker`.
- Cuenta **personal** `spike1861`, separada de la de la facultad. Este repo tiene `user.name`/`user.email`
  locales con el mail noreply de GitHub; no usar la identidad de la facultad.
- Para publicar: subir `VERSION` (sw.js) y `APP_VERSION`, commit y `git push`. Pages tarda ~1 minuto.

## Etapas
1. Registro manual + guardado + backup ✅
2. Gráficas ✅
3. Comidas ✅
4. Proyección ✅
5. Registro con IA (texto y voz) con fallback ✅
