// Inicio: empezar entrenamiento, peso corporal, últimos entrenamientos, recordatorio de backup.
import * as db from '../db.js';
import { loadAll, getSettings, activeSessionOf, exMapOf, needsBackupReminder } from '../data.js';
import { esc, today, longDate, dayLabel, fmtKg, fmtNum, formatDate } from '../util.js';
import { sessionStats, makeBodyweightLookup, sessionKey } from '../calc.js';
import { icons } from '../ui.js';
import { startTilesHTML, startFlow, startPastSheet, bodyweightSheet } from './shared.js';
import { exportBackupFlow } from './backup-ui.js';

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
      <header class="page-head">
        <div class="eyebrow">${esc(longDate(today()))}</div>
        <h1 class="large-title">Inicio</h1>
      </header>
      ${activeCard()}
      ${active ? '' : `<div class="section-title">Empezar</div>${startTilesHTML(all)}`}

      <div class="section-title">Peso corporal</div>
      <div class="card stat-card">
        <div>
          ${lastBw
            ? `<div class="big-num">${fmtKg(lastBw.kg)}<small> kg</small></div><div class="sub">${dayLabel(lastBw.date)}</div>`
            : `<div class="big-num muted">—</div><div class="sub">Sin registros todavía</div>`}
        </div>
        <button class="btn small tinted" data-action="bw">${icons.plus} Registrar</button>
      </div>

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
