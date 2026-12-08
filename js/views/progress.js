// Progreso: resumen con gráficas y detalle por ejercicio.
import { loadAll, exMapOf } from '../data.js';
import { esc, today, fmtKg, fmtNum, formatDate, daysBetween } from '../util.js';
import { makeBodyweightLookup, summarizeSets, kgText } from '../calc.js';
import { MUSCLES } from '../defaults.js';
import {
  RANGES, rangeStart, exerciseSeries, weeklyMuscleVolume, bodyweightTrend, dailyActivity,
  personalRecords, exerciseSummaries, MUSCLE_BUCKETS,
} from '../stats.js';
import {
  mountChart, e1rmOption, maxWeightOption, maxRepsOption, volumeBarsOption, weeklyStackOption,
  bodyweightOption, heatmapOption, recordsOption, sparkline, C, HEAT_PIECES,
} from '../charts.js';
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
  const ds = [...all.sessions.map((s) => s.date), ...all.bodyweight.map((b) => b.date)].sort();
  return ds[0] || null;
}

// ---------- resumen ----------
export const overview = {
  async render(el) {
    const all = await loadAll();
    const exMap = exMapOf(all.exercises);
    const bw = makeBodyweightLookup(all.bodyweight);
    const range = getRange();
    const to = today();
    const from = rangeStart(range, to, firstDateOf(all));
    const ctx = { sets: all.sets, sessions: all.sessions, exMap, bw };
    const hasTraining = all.sets.some((s) => s.done);

    if (!hasTraining && !all.bodyweight.length) {
      el.innerHTML = `<div class="page"><header class="page-head"><h1 class="large-title">Progreso</h1></header>
        <p class="hint center">Cuando registres entrenamientos o tu peso, acá vas a ver cómo evolucionás.</p></div>`;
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
  },
};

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
            : chartCard({ id: 'e1rm', title: '1RM estimado', sub: 'Mejor serie de cada sesión (fórmula de Epley)', empty: !inRange.some((p) => p.e1rm != null) })}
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
    else mount('e1rm', e1rmOption({ points, from, to }));
    mount('max', maxWeightOption({ points, from, to }));
    mount('vol', volumeBarsOption({ points, from, to }));
  },
};
