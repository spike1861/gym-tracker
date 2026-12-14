// Gráficas con ECharts: carga diferida, tema único y constructores de cada gráfica.
// Reglas (ver CLAUDE.md): un solo eje Y, colores por entidad en orden fijo, huecos (no ceros),
// líneas de 2px, puntos de 8px con anillo del color de fondo, barras ≤24px con punta redondeada.
import { esc, fmtNum, fmtKg, formatDate, toDateKey, daysBetween, addDays } from './util.js';
import { withGaps } from './stats.js';

// ---------- carga ----------
let loading = null;
export function loadECharts() {
  if (window.echarts) return Promise.resolve(window.echarts);
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/echarts.min.js';
    s.onload = () => resolve(window.echarts);
    s.onerror = () => { loading = null; reject(new Error('No se pudo cargar la librería de gráficas')); };
    document.head.appendChild(s);
  });
  return loading;
}

// ---------- tema (modo oscuro, validado con el validador de paleta sobre #1c1c1e) ----------
export const C = {
  surface: '#1c1c1e',
  text: 'rgba(235,235,245,0.6)',
  text1: '#ffffff',
  grid: 'rgba(255,255,255,0.08)',
  axis: 'rgba(255,255,255,0.18)',
  // Categórica de 8, orden fijo (pasa CVD ΔE ≥ 10 y visión normal ≥ 21 entre vecinos).
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  deemph: '#8e8e93',
  band: 'rgba(51,140,237,0.16)',
  // Secuencial (azul) para el calendario: de poco a mucho.
  seq: ['#1b64be', '#257de0', '#519ced', '#9dc8f7'],
  empty: '#2c2c2e',
};
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';

/** Timestamp de medianoche local de una clave de fecha (para el eje de tiempo). */
export const ts = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const keyOf = (v) => toDateKey(new Date(v));
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function axisDate(v, spanDays) {
  const k = keyOf(v);
  const [y, m, d] = k.split('-').map(Number);
  if (spanDays <= 120) return `${d} ${MONTHS[m - 1]}`;
  // Año completo: "ene 27" se leería como el 27 de enero.
  return m === 1 || spanDays > 500 ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
}

// ---------- instancias ----------
const instances = new Set();
export function disposeCharts() {
  for (const it of instances) {
    it.ro.disconnect();
    it.chart.dispose();
  }
  instances.clear();
}

/** Monta una gráfica en el elemento. Devuelve la instancia (o null si la vista ya cambió). */
export async function mountChart(el, option) {
  const echarts = await loadECharts();
  if (!el.isConnected) return null;
  const chart = echarts.init(el, null, { renderer: 'canvas' });
  chart.setOption({
    backgroundColor: 'transparent',
    textStyle: { fontFamily: FONT, color: C.text },
    animationDuration: 650,
    animationEasing: 'cubicOut',
    animationDurationUpdate: 400,
    ...option,
  });
  const ro = new ResizeObserver(() => chart.resize());
  ro.observe(el);
  instances.add({ chart, ro });
  return chart;
}

// ---------- piezas comunes ----------
const grid = (extra = {}) => ({ left: 4, right: 12, top: 14, bottom: 4, containLabel: true, ...extra });

function timeAxis(from, to) {
  const span = daysBetween(from, to);
  return {
    type: 'time',
    min: ts(from),
    max: ts(to),
    splitNumber: 4,
    axisLine: { lineStyle: { color: C.axis } },
    axisTick: { show: false },
    splitLine: { show: false },
    axisLabel: { color: C.text, fontSize: 11, hideOverlap: true, formatter: (v) => axisDate(v, span) },
  };
}

function valueAxis(extra = {}) {
  return {
    type: 'value',
    splitNumber: 4,
    axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 1) },
    splitLine: { lineStyle: { color: C.grid, width: 1 } },
    axisLine: { show: false },
    axisTick: { show: false },
    ...extra,
  };
}

function tooltip(extra = {}) {
  return {
    confine: false,
    backgroundColor: 'rgba(44,44,46,0.97)',
    borderWidth: 0,
    padding: [8, 12],
    textStyle: { color: C.text1, fontSize: 13, fontFamily: FONT },
    extraCssText: 'border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.55);',
    triggerOn: 'mousemove|click',
    // Arriba del gráfico, siguiendo el dedo en horizontal: no tapa los datos que se están mirando.
    position: (pt, _p, _d, _r, size) => {
      const [w] = size.contentSize;
      const max = size.viewSize[0] - w - 2;
      return [Math.max(2, Math.min(max, pt[0] - w / 2)), 6 - size.contentSize[1]];
    },
    ...extra,
  };
}

const axisPointerLine = { type: 'line', lineStyle: { color: 'rgba(255,255,255,0.35)', width: 1 }, label: { show: false } };

/** HTML del tooltip: valor fuerte primero, nombre después; llave de línea o de bloque. */
export function tipHTML(title, rows) {
  const key = (r) =>
    r.kind === 'rect'
      ? `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${r.color};margin-right:8px"></span>`
      : `<span style="display:inline-block;width:12px;height:2px;border-radius:1px;background:${r.color};margin-right:8px;vertical-align:4px"></span>`;
  return (
    `<div style="font-size:12px;color:${C.text};margin-bottom:4px">${esc(title)}</div>` +
    rows
      .map((r) => `<div style="display:flex;align-items:center;white-space:nowrap">${r.color ? key(r) : ''}<b style="font-weight:600">${esc(r.value)}</b>${r.label ? `<span style="color:${C.text};margin-left:6px">${esc(r.label)}</span>` : ''}</div>`)
      .join('')
  );
}

const lineSeries = (name, data, color, extra = {}) => ({
  name,
  type: 'line',
  data: data.map(([k, v]) => [ts(k), v ?? '-']),
  connectNulls: false,
  smooth: false,
  symbol: 'circle',
  symbolSize: 8,
  showSymbol: data.length <= 80,
  lineStyle: { width: 2, color, cap: 'round', join: 'round' },
  itemStyle: { color, borderColor: C.surface, borderWidth: 2 },
  emphasis: { scale: 1.5, itemStyle: { borderWidth: 2 } },
  ...extra,
});

// ---------- gráficas ----------

/**
 * 1RM estimado por sesión (línea con huecos) y, si hay, la proyección:
 * banda del rango probable (80%), línea punteada central y una línea vertical en "hoy".
 */
export function e1rmOption({ points, from, to, gapDays = 28, projection = null, today = null }) {
  const data = points.filter((p) => p.e1rm != null && p.date >= from);
  const byDate = new Map(data.map((p) => [p.date, p]));
  const proj = projection?.status === 'ok' ? projection : null;
  const curveByTs = new Map((proj?.curve || []).map((c) => [ts(c.date), c]));
  const lastReal = data.length ? ts(data[data.length - 1].date) : -Infinity;
  const r = (v) => Math.round(v * 10) / 10;
  const bandSeries = proj
    ? [
        { name: '_lo', type: 'line', stack: 'band', data: proj.curve.map((c) => [ts(c.date), r(c.lo)]), symbol: 'none', lineStyle: { opacity: 0 }, silent: true, z: 1 },
        { name: '_band', type: 'line', stack: 'band', data: proj.curve.map((c) => [ts(c.date), r(c.hi - c.lo)]), symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: C.band }, silent: true, z: 1 },
        {
          name: 'Proyección', type: 'line', data: proj.curve.map((c) => [ts(c.date), r(c.mid)]), symbol: 'none', z: 2,
          lineStyle: { color: C.series[0], width: 2, type: [5, 4], opacity: 0.9 },
        },
        {
          name: '_marks', type: 'scatter', data: proj.at.map((a) => [ts(a.date), r(a.mid)]), symbolSize: 8, z: 3, silent: true,
          itemStyle: { color: C.surface, borderColor: C.series[0], borderWidth: 2 },
        },
      ]
    : [];
  const real = lineSeries('1RM estimado', withGaps(data, (p) => p.e1rm, gapDays), C.series[0], { z: 4 });
  if (proj && today) {
    real.markLine = {
      silent: true, symbol: 'none',
      lineStyle: { color: 'rgba(255,255,255,0.3)', type: [3, 3], width: 1 },
      label: { show: true, position: 'end', formatter: 'hoy', color: C.text, fontSize: 11, distance: 2 },
      data: [{ xAxis: ts(today) }],
    };
  }
  return {
    grid: grid({ top: proj ? 18 : 14 }),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ scale: true, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 0) } }),
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: axisPointerLine,
      formatter: (ps) => {
        const p = ps.find((x) => x.seriesName === '1RM estimado' && x.value[1] !== '-');
        const pp = ps.find((x) => x.seriesName === 'Proyección');
        const hoverT = ps[0]?.axisValue;
        if (pp && (!p || hoverT > lastReal + 43200000)) {
          const c = curveByTs.get(pp.value[0]);
          if (c) {
            return tipHTML(formatDate(c.date, { year: 'auto' }), [
              { color: C.series[0], value: `${fmtKg(r(c.mid))} kg`, label: 'proyección' },
              { value: `${fmtKg(r(c.lo))}–${fmtKg(r(c.hi))} kg`, label: 'rango probable' },
            ]);
          }
        }
        if (!p) return '';
        const pt = byDate.get(keyOf(p.value[0]));
        return tipHTML(formatDate(keyOf(p.value[0]), { year: 'auto' }), [
          { color: C.series[0], value: `${fmtKg(r(p.value[1]))} kg`, label: '1RM estimado' },
          ...(pt?.best ? [{ value: `${fmtKg(pt.best.weight)} kg × ${pt.best.reps}`, label: 'mejor serie' }] : []),
        ]);
      },
    }),
    series: [...bandSeries, real],
  };
}

/** Peso máximo por sesión (carga efectiva). */
export function maxWeightOption({ points, from, to, gapDays = 28 }) {
  const data = points.filter((p) => p.maxWeight != null && p.date >= from);
  return {
    grid: grid(),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ scale: true, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 1) } }),
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: axisPointerLine,
      formatter: (ps) => {
        const p = ps.find((x) => x.value[1] !== '-');
        return p ? tipHTML(formatDate(keyOf(p.value[0])), [{ color: C.series[0], value: `${fmtKg(p.value[1])} kg`, label: 'peso máximo' }]) : '';
      },
    }),
    series: [lineSeries('Peso máximo', withGaps(data, (p) => p.maxWeight, gapDays), C.series[0], { step: false })],
  };
}

/** Reps máximas por sesión (para ejercicios de peso corporal sin peso registrado). */
export function maxRepsOption({ points, from, to, gapDays = 28 }) {
  const data = points.filter((p) => p.date >= from);
  return {
    grid: grid(),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ scale: true, minInterval: 1 }),
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: axisPointerLine,
      formatter: (ps) => {
        const p = ps.find((x) => x.value[1] !== '-');
        return p ? tipHTML(formatDate(keyOf(p.value[0])), [{ color: C.series[0], value: `${p.value[1]} reps`, label: 'mejor serie' }]) : '';
      },
    }),
    series: [lineSeries('Reps máximas', withGaps(data, (p) => p.maxReps, gapDays), C.series[0])],
  };
}

/** Volumen por sesión (barras desde cero). */
export function volumeBarsOption({ points, from, to }) {
  const data = points.filter((p) => p.date >= from && p.volume > 0);
  return {
    grid: grid(),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ axisLabel: { color: C.text, fontSize: 11, formatter: kgAxisFormatter(Math.max(0, ...data.map((p) => p.volume))) } }),
    tooltip: tooltip({
      trigger: 'item',
      formatter: (p) => {
        const pt = data[p.dataIndex];
        return tipHTML(formatDate(pt.date), [{ color: C.series[0], kind: 'rect', value: `${fmtNum(pt.volume, 0)} kg`, label: `volumen · ${pt.sets} series` }]);
      },
    }),
    series: [{
      type: 'bar',
      name: 'Volumen',
      data: data.map((p) => [ts(p.date), Math.round(p.volume)]),
      barMaxWidth: 24,
      barMinWidth: 3,
      itemStyle: { color: C.series[0], borderRadius: [4, 4, 0, 0] },
      emphasis: { itemStyle: { color: '#5aa2f0' } },
    }],
  };
}

/** Un solo estilo por eje: compacto ("10 mil") solo si el eje llega a 10.000. */
const kgAxisFormatter = (max) => (max >= 10000 ? (v) => (v ? `${fmtNum(v / 1000, 1)} mil` : '0') : (v) => fmtNum(v, 0));

/** Volumen semanal por grupo muscular (barras apiladas). Colores fijos por grupo. */
export function weeklyStackOption({ weeks, volume, count, buckets }) {
  const visible = buckets.map((b, i) => ({ ...b, color: C.series[i] })).filter((b) => volume[b.key].some((v) => v > 0));
  // La punta redondeada va solo en el segmento de arriba de cada semana.
  const topIdx = weeks.map((_, wi) => {
    let top = -1;
    visible.forEach((b, bi) => { if (volume[b.key][wi] > 0) top = bi; });
    return top;
  });
  const labels = weeks.map((w) => {
    const [, m, d] = w.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  });
  return {
    grid: grid(),
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: C.axis } },
      axisTick: { show: false },
      axisLabel: { color: C.text, fontSize: 11, hideOverlap: true },
    },
    yAxis: valueAxis({ axisLabel: { color: C.text, fontSize: 11, formatter: kgAxisFormatter(Math.max(0, ...weeks.map((_, wi) => visible.reduce((a, b) => a + volume[b.key][wi], 0)))) } }),
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,0.05)' } },
      formatter: (ps) => {
        const wi = ps[0].dataIndex;
        const rows = visible
          .filter((b) => volume[b.key][wi] > 0)
          .reverse()
          .map((b) => ({ color: b.color, kind: 'rect', value: `${fmtNum(volume[b.key][wi], 0)} kg`, label: `${b.label} · ${count[b.key][wi]} series` }));
        const total = visible.reduce((a, b) => a + volume[b.key][wi], 0);
        return tipHTML(`Semana del ${labels[wi]}`, rows.length ? [...rows, { value: `${fmtNum(total, 0)} kg`, label: 'total' }] : [{ value: 'Sin registros', label: '' }]);
      },
    }),
    series: visible.map((b, bi) => ({
      name: b.label,
      type: 'bar',
      stack: 'v',
      barMaxWidth: 24,
      itemStyle: { color: b.color, borderColor: C.surface, borderWidth: 1 },
      emphasis: { focus: 'series' },
      data: volume[b.key].map((v, wi) => ({
        value: v > 0 ? Math.round(v) : '-',
        itemStyle: topIdx[wi] === bi ? { borderRadius: [4, 4, 0, 0] } : undefined,
      })),
    })),
  };
}

/** Peso corporal: pesajes (puntos grises) + tendencia (línea azul, se corta tras huecos largos). */
export function bodyweightOption({ trend, from, to }) {
  const pts = trend.filter((p) => p.date >= from);
  const trendData = [];
  pts.forEach((p, i) => {
    if (p.restart && i > 0) trendData.push([addDays(p.date, -1), null]);
    trendData.push([p.date, Math.round(p.trend * 10) / 10]);
  });
  const byDate = new Map(pts.map((p) => [p.date, p]));
  return {
    grid: grid(),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ scale: true, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 1) } }),
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: axisPointerLine,
      formatter: (ps) => {
        const p = ps.find((x) => x.value[1] !== '-');
        if (!p) return '';
        const pt = byDate.get(keyOf(p.value[0]));
        if (!pt) return '';
        return tipHTML(formatDate(pt.date), [
          { color: C.deemph, value: `${fmtKg(pt.kg)} kg`, label: 'pesaje' },
          { color: C.series[0], value: `${fmtKg(Math.round(pt.trend * 10) / 10)} kg`, label: 'tendencia' },
        ]);
      },
    }),
    series: [
      {
        name: 'Pesaje',
        type: 'scatter',
        data: pts.map((p) => [ts(p.date), p.kg]),
        symbolSize: 8,
        itemStyle: { color: C.deemph, borderColor: C.surface, borderWidth: 2 },
        z: 2,
      },
      lineSeries('Tendencia', trendData, C.series[0], { showSymbol: false, z: 3 }),
    ],
  };
}

/**
 * Barras por día (o por semana en rangos largos) de un valor de nutrición. Días sin registros = sin barra.
 * points: [{ date, value, days? }] · target: línea punteada de referencia (opcional).
 */
export function nutritionBarsOption({ points, from, to, color, unit, label, target = null, weekly = false }) {
  // Solo se fija el tope si el objetivo queda arriba de los datos (para que la línea se vea); si no, ECharts redondea solo.
  const dataMax = Math.max(0, ...points.map((p) => p.value));
  return {
    grid: grid(),
    xAxis: timeAxis(from, to),
    yAxis: valueAxis({ max: target && target >= dataMax ? niceCeil(target * 1.1) : null, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 0) } }),
    tooltip: tooltip({
      trigger: 'item',
      formatter: (p) => {
        const pt = points[p.dataIndex];
        if (!pt) return '';
        const title = weekly ? `Semana del ${formatDate(pt.date, { weekday: false })}` : formatDate(pt.date);
        const rows = [{ color, kind: 'rect', value: `${fmtNum(pt.value, 0)} ${unit}`, label: weekly ? `${label} · promedio de ${pt.days} ${pt.days === 1 ? 'día' : 'días'}` : label }];
        if (target) rows.push({ value: `${fmtNum(target, 0)} ${unit}`, label: 'objetivo' });
        return tipHTML(title, rows);
      },
    }),
    series: [{
      type: 'bar',
      name: label,
      data: points.map((p) => [ts(p.date), Math.round(p.value)]),
      barMaxWidth: 24,
      barMinWidth: 2,
      itemStyle: { color, borderRadius: [4, 4, 0, 0] },
      emphasis: { itemStyle: { opacity: 0.85 } },
      markLine: target
        ? {
            silent: true,
            symbol: 'none',
            lineStyle: { color: 'rgba(255,255,255,0.55)', type: [4, 4], width: 1 },
            label: { show: true, position: 'insideEndTop', color: C.text, fontSize: 11, formatter: 'objetivo' },
            data: [{ yAxis: target }],
          }
        : undefined,
    }],
  };
}

/**
 * Calorías y peso como dos gráficas apiladas con el mismo eje de tiempo (nunca doble eje Y):
 * arriba calorías promedio por semana, abajo la tendencia de peso.
 */
export function energyWeightOption({ weeks, trend, from, to, kcalColor, weightColor = C.series[0], maintenance = null }) {
  const kcalPts = weeks.filter((w) => w.avgKcal != null);
  const pts = trend.filter((p) => p.date >= from);
  const trendData = [];
  pts.forEach((p, i) => {
    if (p.restart && i > 0) trendData.push([addDays(p.date, -1), null]);
    trendData.push([p.date, Math.round(p.trend * 10) / 10]);
  });
  const weekOf = new Map(kcalPts.map((w) => [w.week, w]));
  const x = (gi) => ({ ...timeAxis(from, to), gridIndex: gi, axisLabel: { ...timeAxis(from, to).axisLabel, show: gi === 1 } });
  const kmax = Math.max(0, ...kcalPts.map((w) => w.avgKcal));
  return {
    axisPointer: { link: [{ xAxisIndex: 'all' }], ...axisPointerLine },
    grid: [
      { left: 4, right: 12, top: 18, height: '38%', containLabel: true },
      { left: 4, right: 12, top: '58%', bottom: 4, containLabel: true },
    ],
    xAxis: [x(0), x(1)],
    yAxis: [
      valueAxis({ gridIndex: 0, splitNumber: 2, max: maintenance && maintenance >= kmax ? niceCeil(maintenance * 1.1) : null, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 0) } }),
      valueAxis({ gridIndex: 1, splitNumber: 2, scale: true, axisLabel: { color: C.text, fontSize: 11, formatter: (v) => fmtNum(v, 1) } }),
    ],
    tooltip: tooltip({
      trigger: 'axis',
      axisPointer: axisPointerLine,
      formatter: (ps) => {
        const t = ps[0]?.value?.[0];
        if (t == null) return '';
        const wk = weekStartKey(keyOf(t));
        const w = weekOf.get(wk);
        let tr = null;
        for (const p of pts) if (p.date <= addDays(wk, 6)) tr = p;
        const rows = [];
        if (w) rows.push({ color: kcalColor, kind: 'rect', value: `${fmtNum(w.avgKcal, 0)} kcal`, label: `promedio · ${w.days} ${w.days === 1 ? 'día' : 'días'}` });
        if (tr && tr.date >= addDays(wk, -14)) rows.push({ color: weightColor, value: `${fmtKg(Math.round(tr.trend * 10) / 10)} kg`, label: 'tendencia de peso' });
        return rows.length ? tipHTML(`Semana del ${formatDate(wk, { weekday: false })}`, rows) : '';
      },
    }),
    series: [
      {
        type: 'bar',
        name: 'Calorías',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: kcalPts.map((w) => [ts(addDays(w.week, 3)), Math.round(w.avgKcal)]),
        barMaxWidth: 18,
        barMinWidth: 3,
        itemStyle: { color: kcalColor, borderRadius: [4, 4, 0, 0] },
        markLine: maintenance
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { color: 'rgba(255,255,255,0.55)', type: [4, 4], width: 1 },
              label: { show: false },
              data: [{ yAxis: maintenance }],
            }
          : undefined,
      },
      lineSeries('Peso (tendencia)', trendData, weightColor, { xAxisIndex: 1, yAxisIndex: 1, showSymbol: false }),
    ],
  };
}

/** Redondea hacia arriba a 1, 2 o 5 × 10^k (topes de eje legibles). */
function niceCeil(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= x);
}

/** Lunes de la semana de una clave de fecha. */
function weekStartKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(k, -wd);
}

/** Escala del calendario: series por día. */
export const HEAT_PIECES = [
  { min: 1, max: 9, label: '1–9' },
  { min: 10, max: 14, label: '10–14' },
  { min: 15, max: 19, label: '15–19' },
  { min: 20, label: '20+' },
].map((p, i) => ({ ...p, color: C.seq[i] }));

/** Calendario de días entrenados (series por día). Más de 26 semanas se parte en dos filas. */
export function heatmapOption({ activity, from, to, width = 340 }) {
  const rows = [];
  let end = to;
  const minFrom = addDays(to, -364);
  const start = from < minFrom ? minFrom : from;
  while (end >= start && rows.length < 2) {
    const s = addDays(end, -181) < start ? start : addDays(end, -181);
    rows.unshift([s, end]);
    end = addDays(s, -1);
  }
  const weeksIn = (a, b) => Math.ceil((daysBetween(a, b) + 1) / 7) + 1;
  const maxWeeks = Math.max(...rows.map(([a, b]) => weeksIn(a, b)));
  const left = 20;
  const cell = Math.max(8, Math.min(20, Math.floor((width - left - 4) / maxWeeks)));
  const rowH = cell * 7 + 26;
  const data = [...activity.entries()].filter(([d]) => d >= rows[0][0] && d <= to).map(([d, a]) => [d, a.sets]);
  return {
    tooltip: tooltip({
      trigger: 'item',
      formatter: (p) => {
        const a = activity.get(p.value[0]);
        return a ? tipHTML(formatDate(p.value[0]), [{ color: p.color, kind: 'rect', value: `${a.sets} series`, label: [...a.sessions].join(', ') }]) : '';
      },
    }),
    visualMap: { type: 'piecewise', show: false, pieces: HEAT_PIECES, dimension: 1 },
    calendar: rows.map(([s, e], i) => ({
      top: 20 + i * rowH,
      left,
      cellSize: [cell, cell],
      range: [s, e],
      orient: 'horizontal',
      splitLine: { show: false },
      itemStyle: { color: C.empty, borderColor: C.surface, borderWidth: 2 },
      yearLabel: { show: false },
      monthLabel: { nameMap: MONTHS, color: C.text, fontSize: 11, margin: 6, align: 'left' },
      dayLabel: { firstDay: 1, nameMap: ['D', 'L', 'M', 'M', 'J', 'V', 'S'], color: C.text, fontSize: 10, margin: 6 },
    })),
    series: rows.map((_, i) => ({
      type: 'heatmap',
      coordinateSystem: 'calendar',
      calendarIndex: i,
      data: data.filter(([d]) => d >= rows[i][0] && d <= rows[i][1]),
      itemStyle: { borderRadius: 3, borderColor: C.surface, borderWidth: 2 },
    })),
    _height: 20 + rows.length * rowH - 6,
  };
}

/** Récords en el tiempo: un punto por récord, una fila por ejercicio. */
export function recordsOption({ prs, names, from, to }) {
  const list = prs.filter((p) => p.date >= from);
  const cats = [...new Set(list.map((p) => p.exerciseId))].sort((a, b) => (names.get(a) || '').localeCompare(names.get(b) || '', 'es'));
  return {
    grid: grid({ left: 4, top: 8 }),
    xAxis: timeAxis(from, to),
    yAxis: {
      type: 'category',
      data: cats.map((id) => names.get(id) || '?'),
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: C.grid } },
      axisLabel: { color: C.text, fontSize: 11, width: 110, overflow: 'truncate' },
    },
    tooltip: tooltip({
      trigger: 'item',
      formatter: (p) => {
        const r = list[p.dataIndex];
        return tipHTML(`${formatDate(r.date)} · ${names.get(r.exerciseId) || ''}`, [
          { color: C.series[0], value: `${fmtKg(Math.round(r.e1rm * 10) / 10)} kg`, label: `1RM est. (antes ${fmtKg(Math.round(r.prev * 10) / 10)})` },
          { value: `${fmtKg(r.best.weight)} kg × ${r.best.reps}`, label: 'serie' },
        ]);
      },
    }),
    series: [{
      type: 'scatter',
      data: list.map((r) => [ts(r.date), cats.indexOf(r.exerciseId)]),
      symbolSize: 12,
      itemStyle: { color: C.series[0], borderColor: C.surface, borderWidth: 2 },
      emphasis: { scale: 1.4 },
    }],
    _height: Math.max(120, 40 + cats.length * 30),
  };
}

// ---------- sparkline (SVG liviano, sin ECharts) ----------
/** Mini línea para filas y tarjetas. Gris de baja jerarquía, último punto en azul. */
export function sparkline(values, { w = 64, h = 24 } = {}) {
  const vals = values.filter((v) => v != null);
  if (vals.length < 2) return '';
  const min = Math.min(...vals), max = Math.max(...vals);
  const pad = 3;
  const x = (i) => pad + (i * (w - 2 * pad)) / (values.length - 1);
  const y = (v) => (max === min ? h / 2 : h - pad - ((v - min) * (h - 2 * pad)) / (max - min));
  let d = '';
  values.forEach((v, i) => {
    if (v == null) return;
    d += `${d && values[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  const li = values.length - 1 - [...values].reverse().findIndex((v) => v != null);
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${C.deemph}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${x(li).toFixed(1)}" cy="${y(values[li]).toFixed(1)}" r="3" fill="${C.series[0]}"/></svg>`;
}

/** Mini barras (semanas). null = hueco (no se dibuja nada). */
export function sparkbars(values, { w = 120, h = 32, highlightLast = true } = {}) {
  const max = Math.max(1, ...values.filter((v) => v != null));
  const n = values.length;
  const gap = 2;
  const bw = Math.min(8, (w - gap * (n - 1)) / n);
  const total = n * bw + (n - 1) * gap;
  const off = w - total;
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${values
    .map((v, i) => {
      if (v == null || v <= 0) return `<rect x="${(off + i * (bw + gap)).toFixed(1)}" y="${h - 2}" width="${bw.toFixed(1)}" height="2" rx="1" fill="rgba(255,255,255,0.08)"/>`;
      const bh = Math.max(3, (v / max) * (h - 2));
      const color = highlightLast && i === n - 1 ? C.series[0] : C.deemph;
      return `<rect x="${(off + i * (bw + gap)).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${color}"/>`;
    })
    .join('')}</svg>`;
}
