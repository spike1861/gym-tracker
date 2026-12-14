// Progreso: resumen con gráficas y detalle por ejercicio.
import { loadAll, exMapOf, getSettings } from '../data.js';
import { esc, today, fmtKg, fmtNum, formatDate, daysBetween, addDays, durationText } from '../util.js';
import { makeBodyweightLookup, summarizeSets, kgText } from '../calc.js';
import { MUSCLES } from '../defaults.js';
import {
  RANGES, rangeStart, exerciseSeries, weeklyMuscleVolume, bodyweightTrend, dailyActivity,
  personalRecords, exerciseSummaries, MUSCLE_BUCKETS,
} from '../stats.js';
import {
  mountChart, e1rmOption, maxWeightOption, maxRepsOption, volumeBarsOption, weeklyStackOption,
  bodyweightOption, heatmapOption, recordsOption, sparkline, C, HEAT_PIECES,
  nutritionBarsOption, energyWeightOption,
} from '../charts.js';
import { dailyNutrition, nutritionSeries, weeklyEnergy, estimateMaintenance } from '../nutrition.js';
import { projectE1rm, suggestRestart, PROJECTION } from '../projection.js';
import { icons } from '../ui.js';

const RANGE_KEY = 'gym.range';
export const getRange = () => localStorage.getItem(RANGE_KEY) || '3m';
const setRange = (r) => localStorage.setItem(RANGE_KEY, r);

const r1 = (n) => Math.round(n * 10) / 10;

function rangeSeg(range) {
  return `<div class="seg-wrap"><div class="seg" role="tablist">${RANGES.map((r) => `<button role="tab" data-range="${r.key}" class="${r.key === range ? 'on' : ''}">${r.label}</button>`).join('')}</div></div>`;
}

/** Leyenda HTML (siempre visible, se acomoda en varias líneas). kind: rect | line | dot */
function legendHTML(items, prefix = '') {
  return `<div class="legend">${prefix ? `<span class="legend-prefix">${esc(prefix)}</span>` : ''}${items
    .map((i) => `<span class="legend-item"><i class="key ${i.kind || 'rect'}" style="--c:${i.color}"></i>${esc(i.label)}</span>`)
    .join('')}</div>`;
}

function chartCard({ id, title, sub = '', height = 220, table = null, legend = '', empty = false, emptyText = 'Sin registros en este período.' }) {
  return `
    <section class="card chart-card">
      <div class="chart-head">
        <div class="chart-title">${esc(title)}</div>
        ${sub ? `<div class="chart-sub">${sub}</div>` : ''}
      </div>
      ${empty ? `<div class="chart-empty">${esc(emptyText)}</div>` : `<div class="chart" data-chart="${id}" style="height:${height}px"></div>${legend}`}
      ${table && !empty ? `
        <button class="chart-table-btn" data-toggle-table="${id}">Ver datos</button>
        <div class="chart-table" data-table="${id}" hidden>${table}</div>` : ''}
    </section>`;
}

const tableHTML = (head, rows) =>
  `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

function bindCommon(el, rerender) {
  el.onclick = (e) => {
    const r = e.target.closest('[data-range]');
    if (r) {
      setRange(r.dataset.range);
      return rerender();
    }
    const t = e.target.closest('[data-toggle-table]');
    if (t) {
      const box = el.querySelector(`[data-table="${t.dataset.toggleTable}"]`);
      box.hidden = !box.hidden;
      t.textContent = box.hidden ? 'Ver datos' : 'Ocultar datos';
    }
    const more = e.target.closest('[data-more]');
    if (more) {
      el.querySelectorAll('.ex-extra').forEach((x) => (x.hidden = false));
      more.remove();
    }
  };
}

function firstDateOf(all) {
  const ds = [...all.sessions.map((s) => s.date), ...all.bodyweight.map((b) => b.date), ...(all.meals || []).map((m) => m.date)].sort();
  return ds[0] || null;
}

// ---------- resumen ----------
export const overview = {
  async render(el) {
    const [all, settings] = await Promise.all([loadAll(), getSettings()]);
    const exMap = exMapOf(all.exercises);
    const bw = makeBodyweightLookup(all.bodyweight);
    const range = getRange();
    const to = today();
    const from = rangeStart(range, to, firstDateOf(all));
    const ctx = { sets: all.sets, sessions: all.sessions, exMap, bw };
    const hasTraining = all.sets.some((s) => s.done);

    if (!hasTraining && !all.bodyweight.length && !all.meals.length) {
      el.innerHTML = `<div class="page"><header class="page-head"><h1 class="large-title">Progreso</h1></header>
        <p class="hint center">Cuando registres entrenamientos, comidas o tu peso, acá vas a ver cómo evolucionás.</p></div>`;
      el.onclick = null;
      return;
    }

    const summaries = exerciseSummaries({ ...ctx, from }).filter((s) => exMap.has(s.exerciseId));
    const weekly = weeklyMuscleVolume({ ...ctx, from, to });
    const weeklyHas = MUSCLE_BUCKETS.some((b) => weekly.volume[b.key].some((v) => v > 0));
    const trend = bodyweightTrend(all.bodyweight);
    const trendIn = trend.filter((p) => p.date >= from);
    const activity = dailyActivity(ctx);
    const daysIn = [...activity.keys()].filter((d) => d >= from && d <= to).length;
    const prs = personalRecords(ctx);
    const prsIn = prs.filter((p) => p.date >= from);
    const names = new Map(all.exercises.map((e) => [e.id, e.name]));
    const rec = recordsOption({ prs, names, from, to });

    // Nutrición
    const daily = dailyNutrition(all.meals);
    const protein = nutritionSeries(daily, 'protein', from, to);
    const kcal = nutritionSeries(daily, 'kcal', from, to);
    const hasMeals = all.meals.length > 0;
    const weeksIn = hasMeals ? weeklyEnergy({ meals: all.meals, bodyweight: all.bodyweight, from, to }) : [];
    // El mantenimiento se estima siempre con las últimas 8 semanas (independiente del rango elegido).
    const maint = hasMeals ? estimateMaintenance({ meals: all.meals, bodyweight: all.bodyweight, from: addDays(to, -55), to }) : null;
    const avg = (pts) => (pts.length ? pts.reduce((a, p) => a + p.value * p.days, 0) / pts.reduce((a, p) => a + p.days, 0) : null);
    const loggedDays = protein.points.reduce((a, p) => a + p.days, 0);
    const kcalDays = kcal.points.reduce((a, p) => a + p.days, 0);
    const KCAL_COLOR = C.series[1];
    const PROT_COLOR = C.series[6];
    const WEIGHT_COLOR = C.series[0];
    const maintText = () => {
      if (!maint || maint.kcal == null) {
        const why = maint?.reason === 'pocos-pesajes'
          ? `pesajes que cubran al menos 2 semanas (ahora: ${maint.weighIns} ${maint.weighIns === 1 ? 'pesaje' : 'pesajes'})`
          : `al menos 10 días con comidas registradas (ahora: ${maint?.days ?? 0})`;
        return `Para estimar tu mantenimiento hacen falta, en las últimas 8 semanas, ${why}.`;
      }
      const conf = { low: 'Confianza baja: hay pocos datos, tomalo como una primera idea.', medium: 'Confianza media.', high: 'Confianza alta.' }[maint.confidence];
      const kgw = maint.kgPerWeek;
      const trendTxt = Math.abs(kgw) < 0.05 ? 'tu peso estuvo estable' : `tu peso ${kgw < 0 ? 'bajó' : 'subió'} ${fmtKg(r1(Math.abs(kgw)))} kg por semana`;
      return `Mantenimiento estimado: <b>${fmtNum(maint.kcal, 0)} kcal/día</b> (probable entre ${fmtNum(maint.range[0], 0)} y ${fmtNum(maint.range[1], 0)}). En las últimas 8 semanas comiste en promedio ${fmtNum(maint.avgKcal, 0)} kcal los días que registraste y ${trendTxt}. ${conf} Supone que los días registrados son representativos y ≈7.700 kcal por kg.`;
    };
    const nutritionHTML = () => !hasMeals ? '' : `
        <div class="section-title">Nutrición</div>
        ${chartCard({
          id: 'protein',
          title: 'Proteína',
          sub: protein.points.length ? `Promedio ${fmtNum(avg(protein.points), 0)} g por día registrado · ${loggedDays} ${loggedDays === 1 ? 'día' : 'días'}${protein.weekly ? ' · barras = promedio semanal' : ''}` : '',
          height: 190,
          empty: !protein.points.length,
          emptyText: 'Sin comidas con proteína en este período.',
          table: tableHTML([protein.weekly ? 'Semana' : 'Día', 'Proteína'], [...protein.points].reverse().map((p) => [formatDate(p.date, { weekday: !protein.weekly }), `${fmtNum(p.value, 0)} g`])),
        })}
        ${chartCard({
          id: 'kcal',
          title: 'Calorías',
          sub: kcal.points.length ? `Promedio ${fmtNum(avg(kcal.points), 0)} kcal por día registrado · ${kcalDays} ${kcalDays === 1 ? 'día' : 'días'}${kcal.weekly ? ' · barras = promedio semanal' : ''}` : '',
          height: 190,
          empty: !kcal.points.length,
          emptyText: 'Sin calorías registradas en este período.',
          table: tableHTML([kcal.weekly ? 'Semana' : 'Día', 'Calorías'], [...kcal.points].reverse().map((p) => [formatDate(p.date, { weekday: !kcal.weekly }), `${fmtNum(p.value, 0)} kcal`])),
        })}
        ${chartCard({
          id: 'energy',
          title: 'Calorías y peso',
          sub: 'Arriba: calorías promedio por semana. Abajo: tendencia de tu peso.',
          height: 260,
          empty: !weeksIn.some((w) => w.avgKcal != null),
          emptyText: 'Sin calorías registradas en este período.',
          legend: legendHTML([{ label: 'Calorías (promedio semanal)', color: KCAL_COLOR }, ...(maint?.kcal ? [{ label: 'Mantenimiento est.', color: 'rgba(255,255,255,0.55)', kind: 'dash' }] : []), { label: 'Peso (tendencia)', color: WEIGHT_COLOR, kind: 'line' }]),
          table: tableHTML(['Semana', 'kcal/día', 'Días', 'Δ peso'], [...weeksIn].filter((w) => w.avgKcal != null).reverse().map((w) => [
            formatDate(w.week, { weekday: false }), fmtNum(w.avgKcal, 0), String(w.days),
            w.deltaKg == null ? '—' : `${w.deltaKg > 0 ? '+' : w.deltaKg < 0 ? '−' : ''}${fmtKg(r1(Math.abs(w.deltaKg)))} kg`,
          ])),
        })}
        <p class="hint maint">${maintText()}</p>`;

    const exRow = (s, i) => {
      const ex = exMap.get(s.exerciseId);
      const delta = s.delta != null && Math.abs(s.delta) >= 0.1
        ? ` · <span class="${s.delta > 0 ? 'green' : ''}">${s.delta > 0 ? '+' : '−'}${fmtKg(r1(Math.abs(s.delta)))} kg</span>`
        : '';
      return `
        <a class="row link ${i >= 6 ? 'ex-extra' : ''}" href="#/progreso/ejercicio/${s.exerciseId}" ${i >= 6 ? 'hidden' : ''}>
          <div class="row-main">
            <div class="row-label">${esc(ex.name)}</div>
            <div class="sub">${s.current != null ? `1RM est. ${fmtKg(r1(s.current))} kg${delta}` : `${s.sessions} sesiones`} · ${formatDate(s.lastDate, { weekday: false })}</div>
          </div>
          ${sparkline(s.spark)}${icons.chevron}
        </a>`;
    };

    const bwSub = trendIn.length
      ? (() => {
          const last = trendIn[trendIn.length - 1];
          const d = last.trend - trendIn[0].trend;
          return `Tendencia ${fmtKg(r1(last.trend))} kg${trendIn.length > 1 && Math.abs(d) >= 0.1 ? ` · ${d > 0 ? '+' : '−'}${fmtKg(r1(Math.abs(d)))} kg en el período` : ''}`;
        })()
      : '';

    el.innerHTML = `
      <div class="page">
        <header class="page-head"><h1 class="large-title">Progreso</h1></header>
        ${rangeSeg(range)}

        ${summaries.length ? `
          <div class="section-title">Ejercicios</div>
          <div class="group">${summaries.map(exRow).join('')}</div>
          ${summaries.length > 6 ? `<button class="link-btn center" data-more>Ver los ${summaries.length}</button>` : ''}` : ''}

        <div class="section-title">Resumen</div>
        ${chartCard({
          id: 'weekly',
          title: 'Volumen semanal por grupo',
          sub: 'Kilos levantados (carga × reps) por semana',
          height: 240,
          empty: !weeklyHas,
          legend: legendHTML(MUSCLE_BUCKETS.map((b, i) => ({ label: b.label, color: C.series[i], key: b.key })).filter((b) => weekly.volume[b.key].some((v) => v > 0))),
          table: tableHTML(['Semana', 'Total kg', 'Series'], weekly.weeks.map((w, i) => {
            const tot = MUSCLE_BUCKETS.reduce((a, b) => a + weekly.volume[b.key][i], 0);
            const n = MUSCLE_BUCKETS.reduce((a, b) => a + weekly.count[b.key][i], 0);
            return [formatDate(w, { weekday: false }), n ? fmtNum(tot, 0) : '—', n ? String(n) : '—'];
          }).reverse()),
        })}
        ${chartCard({
          id: 'bw',
          title: 'Peso corporal',
          sub: bwSub,
          height: 210,
          empty: !trendIn.length,
          legend: legendHTML([{ label: 'Pesaje', color: C.deemph, kind: 'dot' }, { label: 'Tendencia', color: C.series[0], kind: 'line' }]),
          emptyText: 'Sin pesajes en este período.',
          table: tableHTML(['Fecha', 'Pesaje', 'Tendencia'], [...trendIn].reverse().map((p) => [formatDate(p.date), `${fmtKg(p.kg)} kg`, `${fmtKg(r1(p.trend))} kg`])),
        })}
        ${chartCard({
          id: 'heat',
          title: 'Días entrenados',
          sub: `${daysIn} ${daysIn === 1 ? 'día' : 'días'} con registros${daysBetween(from, to) > 364 ? ' · últimos 12 meses' : ''}`,
          height: 150,
          legend: legendHTML(HEAT_PIECES.map((p) => ({ label: p.label, color: p.color })), 'Series por día'),
        })}
        ${chartCard({
          id: 'records',
          title: 'Récords personales',
          sub: prsIn.length ? `${prsIn.length} ${prsIn.length === 1 ? 'nuevo máximo' : 'nuevos máximos'} de 1RM estimado` : '',
          height: rec._height,
          empty: !prsIn.length,
          emptyText: 'Sin récords nuevos en este período. La primera vez que hacés un ejercicio queda como referencia.',
        })}
        ${prsIn.length ? `<div class="group">${prsIn.slice(0, 8).map((p) => `
          <a class="row link" href="#/sesion/${p.sessionId}">
            <div class="row-main"><div class="row-label">${esc(names.get(p.exerciseId) || '')}</div>
              <div class="sub">${fmtKg(p.best.weight)} kg × ${p.best.reps} · 1RM est. ${fmtKg(r1(p.e1rm))} kg <span class="green">(+${fmtKg(r1(p.e1rm - p.prev))})</span></div></div>
            <span class="row-value">${formatDate(p.date, { weekday: false })}</span>${icons.chevron}
          </a>`).join('')}</div>` : ''}
        ${nutritionHTML()}
      </div>`;

    bindCommon(el, () => overview.render(el));
    const mount = (id, opt) => {
      const node = el.querySelector(`[data-chart="${id}"]`);
      if (node) mountChart(node, opt);
    };
    mount('weekly', weeklyStackOption({ ...weekly, buckets: MUSCLE_BUCKETS }));
    mount('bw', bodyweightOption({ trend, from, to }));
    const heatNode = el.querySelector('[data-chart="heat"]');
    if (heatNode) {
      const heat = heatmapOption({ activity, from, to, width: heatNode.clientWidth });
      heatNode.style.height = heat._height + 'px';
      mountChart(heatNode, heat);
    }
    mount('records', rec);
    if (hasMeals) {
      mount('protein', nutritionBarsOption({ ...protein, from, to, color: PROT_COLOR, unit: 'g', label: 'proteína', target: settings.proteinTarget }));
      mount('kcal', nutritionBarsOption({ ...kcal, from, to, color: KCAL_COLOR, unit: 'kcal', label: 'calorías', target: settings.kcalTarget }));
      mount('energy', energyWeightOption({ weeks: weeksIn, trend, from, to, kcalColor: KCAL_COLOR, weightColor: WEIGHT_COLOR, maintenance: maint?.kcal }));
    }
  },
};

// ---------- proyección ----------
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Bloque "Proyección" del detalle: rango a 4 y 8 semanas + una frase de confianza; o por qué no hay. */
function projectionHTML(proj, { restart, inc }) {
  if (!proj || proj.status === 'none') return '';
  const kg = (v) => fmtKg(Math.round(v * 2) / 2); // a medio kilo: más precisión sería falsa
  if (proj.status === 'paused') {
    const when = formatDate(proj.last.date, { weekday: false });
    const tip = restart
      ? `Para retomar, probá con <b>${fmtKg(restart.weight)} kg</b> (≈${Math.round(restart.factor * 100)}% de los ${fmtKg(restart.fromWeight)} kg de la última vez) y subí desde ahí.`
      : 'Podés retomar con un peso parecido al de la última vez, o un salto menos si lo sentís pesado.';
    return `
      <div class="section-title">Proyección</div>
      <div class="card proj-card">
        <div class="proj-title">La última vez fue hace ${durationText(proj.daysSinceLast)} (${when})</div>
        <p class="proj-text">${tip} La proyección vuelve a aparecer cuando lo hagas unas semanas seguidas.</p>
      </div>`;
  }
  if (proj.status === 'few') {
    return `
      <div class="section-title">Proyección</div>
      <div class="card proj-card">
        <p class="proj-text">Con ${plural(proj.n, 'sesión', 'sesiones')}${proj.afterBreak ? ' desde que volviste' : ''} todavía no alcanza para proyectar: hacen falta al menos ${PROJECTION.minSessions} sesiones en 2 semanas o más.</p>
      </div>`;
  }
  const span = durationText(Math.max(1, proj.spanDays));
  const sentence = {
    high: `Con ${proj.n} sesiones en ${span}, es una proyección bastante confiable si seguís entrenando parecido.`,
    medium: `Con ${proj.n} sesiones en ${span}, es una estimación razonable, pero con margen.`,
    low: proj.n < 6
      ? `Con solo ${proj.n} sesiones es una primera idea: el rango es amplio y se va a ir afinando a medida que registres más.`
      : 'Tus resultados varían bastante de una sesión a otra, así que el rango es amplio: tomala como orientativa.',
  }[proj.confidence];
  const extra = [
    proj.trend === 'down' ? 'Ojo: con estos datos la curva viene bajando.' : proj.trend === 'flat' ? 'Por ahora la curva viene estable.' : '',
    proj.afterBreak ? `Cuenta desde que volviste después de la pausa.` : '',
  ].filter(Boolean).join(' ');
  return `
    <div class="section-title">Proyección</div>
    <div class="tiles">
      ${proj.at.map((a) => `
        <div class="tile proj-tile">
          <div class="tile-label">En ${a.days / 7} semanas</div>
          <div class="tile-value">${kg(a.lo)}–${kg(a.hi)}<small> kg</small></div>
          <div class="sub">Más probable: ${kg(a.mid)}</div>
        </div>`).join('')}
    </div>
    <p class="hint proj-hint"><span class="conf conf-${proj.confidence}">${{ high: 'Confianza alta', medium: 'Confianza media', low: 'Confianza baja' }[proj.confidence]}</span> ${sentence}${extra ? ' ' + extra : ''}</p>`;
}

// ---------- detalle de un ejercicio ----------
export const exercise = {
  async render(el, { id }) {
    const all = await loadAll();
    const exMap = exMapOf(all.exercises);
    const ex = exMap.get(id);
    if (!ex) {
      el.innerHTML = `<div class="page"><div class="nav"><a class="nav-back" href="#/progreso">${icons.back} Progreso</a></div><p class="hint center">Ejercicio no encontrado.</p></div>`;
      return;
    }
    const bw = makeBodyweightLookup(all.bodyweight);
    const range = getRange();
    const to = today();
    const points = exerciseSeries(id, { sets: all.sets, sessions: all.sessions, exMap, bw });
    const from = rangeStart(range, to, points[0]?.date);
    const inRange = points.filter((p) => p.date >= from);
    const withE = points.filter((p) => p.e1rm != null);
    const useReps = !withE.length; // peso corporal sin pesajes: se grafican reps
    const current = withE[withE.length - 1];
    const before = withE.filter((p) => p.date < from);
    const firstIn = withE.find((p) => p.date >= from);
    const base = before.length ? before[before.length - 1] : firstIn;
    const delta = current && base && current !== base && current.date >= from ? current.e1rm - base.e1rm : null;
    const best = withE.reduce((a, p) => (!a || p.e1rm > a.e1rm ? p : a), null);
    const sessionsById = new Map(all.sessions.map((s) => [s.id, s]));
    const proj = useReps ? null : projectE1rm(points, to);
    let restart = null;
    if (proj?.status === 'paused') {
      const lastSets = all.sets.filter((s) => s.sessionId === proj.last.sessionId && s.exerciseId === id && s.done).sort((a, b) => a.order - b.order);
      restart = suggestRestart(lastSets, proj.daysSinceLast, ex.increment || 2.5);
    }
    const chartTo = proj?.status === 'ok' ? proj.at[proj.at.length - 1].date : to;

    const hero = useReps
      ? `<div class="hero"><div class="hero-num">${points.length ? Math.max(...points.map((p) => p.maxReps)) : '—'}<small> reps</small></div>
           <div class="sub">Mejor serie. Registrá tu peso corporal para estimar el 1RM.</div></div>`
      : `<div class="hero">
           <div class="hero-label">1RM estimado</div>
           <div class="hero-num">${fmtKg(r1(current.e1rm))}<small> kg</small></div>
           <div class="sub">${delta != null && Math.abs(delta) >= 0.1 ? `<span class="${delta > 0 ? 'green' : ''}">${delta > 0 ? '+' : '−'}${fmtKg(r1(Math.abs(delta)))} kg</span> en el período · ` : ''}${formatDate(current.date)} · ${fmtKg(current.best.weight)} kg × ${current.best.reps}</div>
           ${best && best !== current ? `<div class="sub">Máximo: ${fmtKg(r1(best.e1rm))} kg (${formatDate(best.date, { year: true })})</div>` : ''}
         </div>`;

    const historyRows = [...inRange].reverse().map((p) => {
      const ss = all.sets.filter((s) => s.sessionId === p.sessionId && s.exerciseId === id && s.done).sort((a, b) => a.order - b.order);
      return `
        <a class="row link" href="#/sesion/${p.sessionId}">
          <div class="row-main"><div class="row-label">${esc(summarizeSets(ss, ex))}</div>
            <div class="sub">${formatDate(p.date)} · ${esc(sessionsById.get(p.sessionId)?.name || '')}</div></div>
          <span class="row-value">${p.e1rm != null ? `${fmtKg(r1(p.e1rm))} kg` : ''}</span>${icons.chevron}
        </a>`;
    }).join('');

    el.innerHTML = `
      <div class="page">
        <div class="nav"><a class="nav-back" href="#/progreso">${icons.back} Progreso</a></div>
        <header class="page-head tight">
          <h1 class="large-title">${esc(ex.name)}</h1>
          <div class="subtitle">${esc(MUSCLES[ex.muscle] || '')} · ${points.length} ${points.length === 1 ? 'sesión' : 'sesiones'}</div>
        </header>
        ${rangeSeg(range)}
        ${points.length ? hero : '<p class="hint center">Todavía no hay series de este ejercicio.</p>'}
        ${points.length ? `
          ${useReps
            ? chartCard({ id: 'reps', title: 'Reps máximas por sesión', empty: !inRange.length })
            : chartCard({
                id: 'e1rm',
                title: '1RM estimado',
                sub: 'Mejor serie de cada sesión (fórmula de Epley)',
                empty: !inRange.some((p) => p.e1rm != null) && proj?.status !== 'ok',
                legend: proj?.status === 'ok' ? legendHTML([{ label: '1RM estimado', color: C.series[0], kind: 'line' }, { label: 'Proyección', color: C.series[0], kind: 'dash' }, { label: 'Rango probable (80%)', color: 'rgba(51,140,237,0.35)' }]) : '',
              })}
          ${projectionHTML(proj, { restart, inc: ex.increment })}
          ${chartCard({ id: 'max', title: 'Peso máximo', sub: ex.kind === 'bodyweight' ? 'Peso corporal + lastre' : 'Serie más pesada de cada sesión', height: 190, empty: !inRange.some((p) => p.maxWeight != null) })}
          ${chartCard({ id: 'vol', title: 'Volumen por sesión', sub: 'Series × reps × kg', height: 190, empty: !inRange.some((p) => p.volume > 0) })}
          <div class="group-title">Sesiones del período</div>
          ${historyRows ? `<div class="group">${historyRows}</div>` : '<p class="hint">Sin sesiones en este período.</p>'}` : ''}
      </div>`;

    bindCommon(el, () => exercise.render(el, { id }));
    const mount = (cid, opt) => {
      const node = el.querySelector(`[data-chart="${cid}"]`);
      if (node) mountChart(node, opt);
    };
    if (useReps) mount('reps', maxRepsOption({ points, from, to }));
    else mount('e1rm', e1rmOption({ points, from, to: chartTo, projection: proj, today: to }));
    mount('max', maxWeightOption({ points, from, to }));
    mount('vol', volumeBarsOption({ points, from, to }));
  },
};
