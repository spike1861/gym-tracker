// Historial: entrenamientos por mes y registros de peso corporal (todo editable).
import { loadAll, exMapOf } from '../data.js';
import { esc, fmtKg, fmtNum, formatDate, monthLabel, dayLabel } from '../util.js';
import { sessionStats, makeBodyweightLookup, sessionKey } from '../calc.js';
import { icons } from '../ui.js';
import { bodyweightSheet } from './shared.js';

export async function render(el, params = {}) {
  const tab = params.tab === 'peso' ? 'peso' : 'sesiones';
  const all = await loadAll();
  const exMap = exMapOf(all.exercises);
  const bw = makeBodyweightLookup(all.bodyweight);

  const sessionsHTML = () => {
    const list = [...all.sessions].sort((a, b) => (sessionKey(a) < sessionKey(b) ? 1 : -1));
    if (!list.length) return '<p class="hint center">Todavía no hay entrenamientos. Cuando registres uno, aparece acá.</p>';
    const months = new Map();
    for (const s of list) {
      const m = s.date.slice(0, 7);
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(s);
    }
    return [...months.entries()]
      .map(([m, ss]) => `
        <div class="group-title">${monthLabel(m + '-01')}</div>
        <div class="group">
          ${ss.map((s) => {
            const st = sessionStats(all.sets.filter((x) => x.sessionId === s.id), exMap, bw(s.date));
            const [, , d] = s.date.split('-');
            return `
              <a class="row link hist-row" href="#/sesion/${s.id}">
                <div class="date-badge"><span class="d">${Number(d)}</span><span class="w">${esc(formatDate(s.date).split(' ')[0])}</span></div>
                <div class="row-main">
                  <div class="row-label">${esc(s.name)} ${s.status === 'active' ? '<span class="pill">En curso</span>' : ''}</div>
                  <div class="sub">${st.exercises} ${st.exercises === 1 ? 'ejercicio' : 'ejercicios'} · ${st.sets} series${st.volume ? ` · ${fmtNum(st.volume, 0)} kg` : ''}</div>
                </div>${icons.chevron}
              </a>`;
          }).join('')}
        </div>`)
      .join('');
  };

  const bwSorted = [...all.bodyweight].sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? 1 : -1));
  const bodyweightHTML = () => `
    <button class="btn full tinted" data-action="bw-new">${icons.plus} Registrar peso</button>
    ${bwSorted.length ? `<div class="group">${bwSorted.map((b, i) => {
      const prev = bwSorted[i + 1];
      const delta = prev ? b.kg - prev.kg : null;
      return `
        <button class="row link" data-action="bw-edit" data-id="${b.id}">
          <div class="row-main"><div class="row-label">${fmtKg(b.kg)} kg</div><div class="sub">${esc(dayLabel(b.date))}${b.time ? ' · ' + b.time : ''}${b.note ? ' · ' + esc(b.note) : ''}</div></div>
          ${delta != null && Math.abs(delta) >= 0.05 ? `<span class="row-value">${delta > 0 ? '+' : '−'}${fmtKg(Math.abs(delta))}</span>` : ''}
          ${icons.chevron}
        </button>`;
    }).join('')}</div>` : '<p class="hint center">Sin registros de peso. Pesate cuando quieras: no hace falta que sea regular.</p>'}`;

  el.innerHTML = `
    <div class="page">
      <header class="page-head"><h1 class="large-title">Historial</h1></header>
      <div class="seg-wrap">
        <div class="seg">
          <a href="#/historial" class="${tab === 'sesiones' ? 'on' : ''}">Entrenamientos</a>
          <a href="#/historial/peso" class="${tab === 'peso' ? 'on' : ''}">Peso corporal</a>
        </div>
      </div>
      ${tab === 'sesiones' ? sessionsHTML() : bodyweightHTML()}
    </div>`;

  el.onclick = async (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    if (b.dataset.action === 'bw-new') {
      if (await bodyweightSheet(null, bwSorted[0]?.kg)) render(el, params);
    } else if (b.dataset.action === 'bw-edit') {
      const entry = all.bodyweight.find((x) => x.id === b.dataset.id);
      if (entry && (await bodyweightSheet(entry))) render(el, params);
    }
  };
}
