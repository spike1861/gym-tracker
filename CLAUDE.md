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
js/calc.js                  cálculos puros: 1RM, volumen, última vez, resúmenes
js/stats.js                 series temporales para gráficas: rangos, semanas, tendencia, récords
js/charts.js                ECharts: carga diferida, tema y constructores de cada gráfica; sparklines SVG
js/backup.js                validar/combinar/migrar backups, CSV, compartir
js/defaults.js              ejercicios, plantillas y ajustes por defecto
js/ui.js                    íconos, alertas, hojas, action sheets, toasts
js/timer.js                 temporizador de descanso
js/util.js                  fechas (claves YYYY-MM-DD locales), formato es-AR
js/views/*.js               una vista por pantalla
tests/                      runner + *.test.js; tests/seed.js genera datos de ejemplo (solo desarrollo)
vendor/echarts.min.js       ECharts 6.1.0 (Apache 2.0), se carga solo al abrir Progreso
tools/serve.py              servidor de desarrollo en la red local (sin caché)
tools/make_icons.py         genera los PNG de íconos (Python puro)
```

## Modelo de datos (IndexedDB `gym-tracker`)
- `exercises` {id, name, muscle, kind: 'weight'|'bodyweight', increment, restSec, aliases[], archived}
  - Los ejercicios por defecto tienen ids fijos (`ex-press-banca`) para que backups e IA coincidan.
- `templates` {id, name, order, items: [{exerciseId, sets, reps}]}
- `sessions` {id, date 'YYYY-MM-DD', name, templateId, status: 'active'|'done', startedAt, endedAt,
  note, source: 'manual'|'ai', exerciseIds[] (orden)}
- `sets` {id, sessionId, exerciseId, order, weight (kg; en peso corporal = lastre), reps, done, doneAt}
  - Las series sin marcar (`done:false`) son el plan precargado. **Todos los cálculos usan solo `done`.**
  - Al terminar un entrenamiento se descartan las series sin marcar (se avisa).
- `bodyweight` {id, date, time, kg, note}
- `meta` {key, value}: `settings`, `lastBackupAt`, `backupSnoozeUntil`.
- Todos los registros llevan `createdAt` / `updatedAt` (ISO). `updatedAt` decide al combinar backups.
- Fechas de entrenamiento = clave local `YYYY-MM-DD` (no timestamps), así "ayer" es inequívoco.

## Cálculos
- 1RM estimado: Epley `peso × (1 + reps/30)`; 1 rep = peso; más de 15 reps → no se estima.
- Carga efectiva: con peso = kg; peso corporal = último peso corporal registrado + lastre
  (si no hay peso corporal registrado → no se calcula 1RM/volumen para ese ejercicio).
- Volumen = carga efectiva × reps, sumado por series hechas.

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
- CSV: `series.csv` y `peso.csv` (UTF-8 con BOM, separador coma, punto decimal).
- Recordatorio discreto en Inicio si pasaron `backupReminderDays` (21) desde el último backup
  y hubo cambios. Se puede posponer.

## Desarrollo
- Servidor: `python3 tools/serve.py` → http://localhost:8000 y la IP de la red local para el iPhone.
- Tests: abrir http://localhost:8000/tests/ (el título de la pestaña dice PASS/FAIL).
- Revisar siempre en tamaño iPhone (390×844) antes de entregar.
- Íconos: `python3 tools/make_icons.py`.

## Etapas
1. Registro manual + guardado + backup ✅
2. Gráficas ✅ (proteína/calorías vs peso llegan con la etapa 3)
3. Comidas
4. Proyección
5. Registro con IA (texto y voz) con fallback
