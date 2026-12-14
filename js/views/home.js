// Inicio: empezar entrenamiento y panel con lo importante de un vistazo (sin rachas ni culpas).
import * as db from '../db.js';
import { loadAll, getSettings, activeSessionOf, exMapOf, needsBackupReminder } from '../data.js';
import { esc, today, longDate, dayLabel, fmtKg, fmtNum, formatDate, addDays } from '../util.js';
import { homeSummary, personalRecords, bodyweightTrend, weekStart } from '../stats.js';
import { sparkline, sparkbars } from '../charts.js';
import { sessionStats, makeBodyweightLookup, sessionKey } from '../calc.js';
import { icons } from '../ui.js';
import { sumMacros } from '../nutrition.js';
import { startTilesHTML, startFlow, startPastSheet, bodyweightSheet } from './shared.js';
import { exportBackupFlow } from './backup-ui.js';
import { openCapture } from './ai.js';

export async function render(el) {
  const [all, settings, lastBackupAt, snoozeUntil] = await Promise.all([
    loadAll(), getSettings(), db.getMeta('lastBackupAt'), db.getMeta('backupSnoozeUntil'),
  ]);
  const exMap = exMapOf(all.exercises);
  const bw = makeBodyweightLookup(all.bodyweight);
  const active = activeSessionOf(all.sessions);
  const lastBw = [...all.bodyweight].sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))[0];
  const recent = all.sessions
    .filter((s) => s.status === 'done')
    .sort((a, b) => (sessionKey(a) < sessionKey(b) ? 1 : -1))
    .slice(0, 4);
  const showBackup = needsBackupReminder({ lastBackupAt, snoozeUntil, settings, all });
  const ctx = { sets: all.sets, sessions: all.sessions, exMap, bw };
  const hasTraining = all.sets.some((s) => s.done);
  const sum = homeSummary(ctx);
  const recentPRs = hasTraining ? personalRecords(ctx).filter((p) => p.date >= addDays(today(), -30)).slice(0, 3) : [];
  const bwTrend = bodyweightTrend(all.bodyweight).filter((p) => p.date >= addDays(today(), -90));
  const r1 = (n) => Math.round(n * 10) / 10;
  const pendingCount = all.inputs.filter((x) => x.status === 'pending').length;

  const summaryTiles = () => {
    if (!hasTraining) return '';
    const wk = weekStart(today());
    return `
      <div class="section-title">Resumen</div>
      <div class="tiles">
        <a class="tile" href="#/historial">
          <div class="tile-label">Esta semana</div>
          ${sum.weekSessions
            ? `<div class="tile-value">${sum.weekSessions} <small>${sum.weekSessions === 1 ? 'entreno' : 'entrenos'}</small></div>
               <div class="sub">${sum.weekSets} series · ${fmtNum(sum.weekVolume, 0)} kg</div>`
            : `<div class="tile-value soft">Semana nueva</div><div class="sub">Desde el lunes ${formatDate(wk, { weekday: false })}</div>`}
        </a>
        <a class="tile" href="#/progreso">
          <div class="tile-label">Últimas 4 semanas</div>
          <div class="tile-value">${sum.sessions28} <small>${sum.sessions28 === 1 ? 'entreno' : 'entrenos'}</small></div>
          ${sparkbars(sum.weekly, { w: 132, h: 26 })}
          <div class="tile-cap">Volumen por semana · 12 sem</div>
        </a>
      </div>`;
  };

  const prsCard = () =>
    recentPRs.length
      ? `<div class="section-title">Récords recientes</div>
         <div class="group">${recentPRs.map((p) => `
           <a class="row link" href="#/progreso/ejercicio/${p.exerciseId}">
             <div class="row-main"><div class="row-label">${esc(exMap.get(p.exerciseId)?.name || '')}</div>
               <div class="sub">${fmtKg(p.best.weight)} kg × ${p.best.reps} · 1RM est. ${fmtKg(r1(p.e1rm))} kg <span class="green">(+${fmtKg(r1(p.e1rm - p.prev))})</span></div></div>
             <span class="row-value">${dayLabel(p.date)}</span>${icons.chevron}
           </a>`).join('')}</div>`
      : '';

  const activeCard = () => {
    if (!active) return '';
    const n = all.sets.filter((s) => s.sessionId === active.id && s.done).length;
    return `
      <a class="card resume" href="#/entrenar">
        <div class="resume-dot"></div>
        <div class="resume-main">
          <div class="resume-title">${esc(active.name)} en curso</div>
          <div class="sub">${dayLabel(active.date)} · ${n} ${n === 1 ? 'serie' : 'series'}</div>
        </div>
        <span class="btn small primary">Seguir</span>
      </a>`;
  };

  // Solo aparece si alguna vez registraste comidas (la pestaña Comidas está siempre a mano).
  const mealsCard = () => {
    if (!all.meals.length) return '';
    const todays = all.meals.filter((m) => m.date === today());
    const t = sumMacros(todays);
    return `
      <div class="section-title">Comidas de hoy</div>
      <a class="card home-meals" href="#/comidas">
        <div class="nm">
          ${todays.length
            ? `<div class="big-num">${fmtNum(t.kcal, 0)}<small> kcal</small></div>
               <div class="sub">${fmtNum(t.protein, 0)} g de proteína${settings.proteinTarget ? ` de ${fmtNum(settings.proteinTarget, 0)}` : ''} · ${todays.length} ${todays.length === 1 ? 'comida' : 'comidas'}</div>`
            : `<div class="big-num muted">—</div><div class="sub">Nada registrado hoy</div>`}
        </div>
        <span class="btn small tinted">${icons.plus} Agregar</span>
      </a>`;
  };

  const recentRows = () =>
    recent.length
      ? `<div class="group">${recent
          .map((s) => {
            const st = sessionStats(all.sets.filter((x) => x.sessionId === s.id), exMap, bw(s.date));
            return `<a class="row link" href="#/sesion/${s.id}">
              <div class="row-main"><div class="row-label">${esc(s.name)}</div><div class="sub">${st.sets} series · ${fmtNum(st.volume, 0)} kg</div></div>
              <span class="row-value">${dayLabel(s.date)}</span>${icons.chevron}</a>`;
          })
          .join('')}</div>`
      : `<p class="hint">Cuando termines tu primer entrenamiento aparece acá.</p>`;

  el.innerHTML = `
    <div class="page">
      <header class="page-head head-row">
        <div>
          <div class="eyebrow">${esc(longDate(today()))}</div>
          <h1 class="large-title">Inicio</h1>
        </div>
        <a class="head-icon" href="#/ajustes" aria-label="Ajustes">${icons.gear}</a>
      </header>
      <button class="card ai-cta" data-action="ai">
        <span class="ai-cta-icon">${icons.sparkle}</span>
        <span class="ai-cta-main"><span class="ai-cta-title">Contalo con palabras</span><span class="sub">Escribí o dictá lo que entrenaste, comiste o pesaste</span></span>
        ${icons.chevron}
      </button>
      ${pendingCount ? `<a class="pending-note" href="#/textos">${pendingCount} ${pendingCount === 1 ? 'texto pendiente' : 'textos pendientes'} · Ver</a>` : ''}
      ${activeCard()}
      ${active ? '' : `<div class="section-title">Empezar</div>${startTilesHTML(all)}`}
      ${summaryTiles()}
      ${prsCard()}

      <div class="section-title">Peso corporal</div>
      <div class="card stat-card">
        <div>
          ${lastBw
            ? `<div class="big-num">${fmtKg(lastBw.kg)}<small> kg</small></div><div class="sub">${dayLabel(lastBw.date)}</div>`
            : `<div class="big-num muted">—</div><div class="sub">Sin registros todavía</div>`}
        </div>
        ${bwTrend.length > 1 ? `<a href="#/progreso" class="bw-spark">${sparkline(bwTrend.map((p) => p.trend), { w: 90, h: 34 })}</a>` : ''}
        <button class="btn small tinted" data-action="bw">${icons.plus} Registrar</button>
      </div>

      ${mealsCard()}

      <div class="section-title">Últimos entrenamientos</div>
      ${recentRows()}
      ${recent.length ? '<a class="link-btn center" href="#/historial">Ver todo el historial</a>' : ''}

      ${showBackup ? `
        <div class="backup-note">
          <span>${lastBackupAt ? `Último backup: ${formatDate(lastBackupAt.slice(0, 10))}` : 'Todavía no hiciste un backup'}</span>
          <button class="link-btn" data-action="backup">Hacer backup</button>
          <button class="link-btn muted" data-action="snooze" aria-label="Posponer">Después</button>
        </div>` : ''}
    </div>`;

  el.onclick = async (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    switch (b.dataset.action) {
      case 'ai': if (await openCapture()) render(el); return;
      case 'start': return startFlow(b.dataset.id);
      case 'start-past': return startPastSheet(all);
      case 'bw': if (await bodyweightSheet(null, lastBw?.kg)) render(el); return;
      case 'backup': if (await exportBackupFlow()) render(el); return;
      case 'snooze':
        await db.setMeta('backupSnoozeUntil', new Date(Date.now() + 7 * 86400000).toISOString());
        return render(el);
    }
  };
}
