// Ajustes: descanso, incrementos, plantillas, ejercicios, backup y almacenamiento.
import * as db from '../db.js';
import { getSettings, saveSettings, loadAll } from '../data.js';
import { go } from '../router.js';
import { esc, fmtKg, fmtSize, formatDate, uid } from '../util.js';
import { MUSCLES } from '../defaults.js';
import { icons, actionSheet, confirmDialog, toast } from '../ui.js';
import { exercisePicker, exerciseEditSheet } from './shared.js';
import { exportBackupFlow, exportCSVFlow, importFlow, snapshotsFlow } from './backup-ui.js';
import { APP_VERSION } from '../version.js';

const REST_OPTIONS = [45, 60, 75, 90, 105, 120, 150, 180, 240];
const INC_OPTIONS = [0.5, 1, 1.25, 2, 2.5, 5];
const secLabel = (s) => (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s / 60} min`);

const backNav = (href, label) => `<div class="nav"><a class="nav-back" href="${href}">${icons.back} ${esc(label)}</a></div>`;

// ---------- principal ----------
export const main = {
  async render(el) {
    const [settings, all, lastBackupAt, storage, snaps] = await Promise.all([
      getSettings(), loadAll(), db.getMeta('lastBackupAt'), db.storageInfo(), db.listSnapshots().catch(() => []),
    ]);
    el.innerHTML = `
      <div class="page">
        ${backNav('#/', 'Inicio')}
        <header class="page-head tight"><h1 class="large-title">Ajustes</h1></header>

        <div class="group-title">Entrenamiento</div>
        <div class="group">
          <label class="row"><span class="row-label">Descanso por defecto</span>
            <select class="row-input" data-setting="restSec">${REST_OPTIONS.map((s) => `<option value="${s}" ${s === settings.restSec ? 'selected' : ''}>${secLabel(s)}</option>`).join('')}</select></label>
          <label class="row"><span class="row-label">Saltos de peso</span>
            <select class="row-input" data-setting="defaultIncrement">${INC_OPTIONS.map((i) => `<option value="${i}" ${i === settings.defaultIncrement ? 'selected' : ''}>${fmtKg(i)} kg</option>`).join('')}</select></label>
          <a class="row link" href="#/ajustes/plantillas"><span class="row-label">Plantillas</span><span class="row-value">${all.templates.length}</span>${icons.chevron}</a>
          <a class="row link" href="#/ajustes/ejercicios"><span class="row-label">Ejercicios</span><span class="row-value">${all.exercises.filter((e) => !e.archived).length}</span>${icons.chevron}</a>
        </div>
        <p class="hint">Cada ejercicio puede tener su propio descanso y salto de peso (en Ejercicios).</p>

        <div class="group-title">Backup</div>
        <div class="group">
          <button class="row link" data-action="export"><span class="row-label blue">Exportar backup completo</span></button>
          <button class="row link" data-action="csv"><span class="row-label blue">Exportar a CSV</span></button>
          <button class="row link" data-action="import"><span class="row-label blue">Importar backup</span></button>
          <button class="row link" data-action="snapshots"><span class="row-label">Copias automáticas</span><span class="row-value">${snaps.length}</span>${icons.chevron}</button>
        </div>
        <p class="hint">${lastBackupAt ? `Último backup: ${formatDate(lastBackupAt.slice(0, 10), { year: true })}.` : 'Todavía no hiciste ningún backup.'} Guardalo en iCloud Drive desde la hoja de compartir.</p>

        <div class="group-title">Almacenamiento</div>
        <div class="group">
          <div class="row"><span class="row-label">Almacenamiento persistente</span>
            ${storage.persisted ? '<span class="row-value green">Activado</span>' : `<button class="link-btn" data-action="persist">${storage.persisted === false ? 'Pedir' : 'No disponible'}</button>`}</div>
          <div class="row"><span class="row-label">Espacio usado</span><span class="row-value">${storage.usage != null ? fmtSize(storage.usage) : '—'}</span></div>
          <div class="row"><span class="row-label">Versión de los datos</span><span class="row-value">v${db.DB_VERSION}</span></div>
          <div class="row"><span class="row-label">Versión de la app</span><span class="row-value">${APP_VERSION}</span></div>
        </div>
        <p class="hint">Todo se guarda solo en este teléfono. El almacenamiento persistente evita que iOS borre los datos si falta espacio (requiere la app instalada desde https).</p>
      </div>`;

    el.onchange = async (e) => {
      const sel = e.target.closest('[data-setting]');
      if (!sel) return;
      await saveSettings({ [sel.dataset.setting]: Number(sel.value) });
      toast('Guardado');
    };
    el.onclick = async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const rerender = (changed) => changed && main.render(el);
      switch (b.dataset.action) {
        case 'export': return rerender(await exportBackupFlow());
        case 'csv': return exportCSVFlow();
        case 'import': return rerender(await importFlow());
        case 'snapshots': return rerender(await snapshotsFlow());
        case 'persist': {
          const r = await db.requestPersist();
          toast(r ? 'Almacenamiento persistente activado' : 'iOS no lo concedió todavía (instalá la app desde https)');
          return main.render(el);
        }
      }
    };
  },
};

// ---------- plantillas ----------
export const templates = {
  async render(el) {
    const all = await loadAll();
    el.innerHTML = `
      <div class="page">
        ${backNav('#/ajustes', 'Ajustes')}
        <header class="page-head tight"><h1 class="large-title">Plantillas</h1></header>
        <div class="group">
          ${all.templates.map((t) => `<a class="row link" href="#/ajustes/plantilla/${t.id}"><span class="row-label">${esc(t.name)}</span><span class="row-value">${t.items.length} ejercicios</span>${icons.chevron}</a>`).join('')}
        </div>
        <button class="btn full tinted" data-action="new">${icons.plus} Nueva plantilla</button>
        <p class="hint">El orden de las plantillas define la rotación sugerida (Push → Pull → Legs).</p>
      </div>`;
    el.onchange = null;
    el.onclick = async (e) => {
      if (!e.target.closest('[data-action=new]')) return;
      const t = await db.put('templates', { id: 'tpl-' + uid(), name: 'Nueva plantilla', order: all.templates.length, items: [] });
      go('/ajustes/plantilla/' + t.id);
    };
  },
};

export const templateEdit = {
  async render(el, { id }) {
    const [tpls, exercises] = await Promise.all([db.getAll('templates'), db.getAll('exercises')]);
    tpls.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const t = tpls.find((x) => x.id === id);
    if (!t) return go('/ajustes/plantillas');
    const exMap = new Map(exercises.map((e) => [e.id, e]));
    const save = () => db.put('templates', t);

    const draw = () => {
      const ti = tpls.indexOf(t);
      el.innerHTML = `
        <div class="page">
          ${backNav('#/ajustes/plantillas', 'Plantillas')}
          <header class="page-head tight"><h1 class="large-title">${esc(t.name)}</h1></header>
          <div class="group">
            <label class="row"><span class="row-label">Nombre</span><input class="row-input" data-f="name" value="${esc(t.name)}"></label>
          </div>
          <div class="group-title">Ejercicios</div>
          ${t.items.length ? `<div class="group">${t.items.map((it, i) => {
            const ex = exMap.get(it.exerciseId);
            return `
              <div class="row tpl-item" data-i="${i}">
                <div class="row-main"><div class="row-label">${esc(ex?.name ?? 'Ejercicio borrado')}</div><div class="sub">${esc(MUSCLES[ex?.muscle] ?? '')}</div></div>
                <div class="mini-stepper">
                  <button data-action="sets" data-d="-1" aria-label="Menos series">−</button>
                  <span>${it.sets} ${it.sets === 1 ? 'serie' : 'series'}</span>
                  <button data-action="sets" data-d="1" aria-label="Más series">+</button>
                </div>
                <button class="nav-btn icon" data-action="item-menu" aria-label="Opciones">${icons.more}</button>
              </div>`;
          }).join('')}</div>` : '<p class="hint">Sin ejercicios todavía.</p>'}
          <button class="btn full tinted" data-action="add">${icons.plus} Agregar ejercicio</button>
          <p class="hint">Las series de acá se usan solo la primera vez. Después, cada ejercicio arranca con lo que hiciste la última vez.</p>
          <div class="group">
            ${ti > 0 ? '<button class="row link" data-action="move" data-d="-1"><span class="row-label blue">Mover antes en la rotación</span></button>' : ''}
            ${ti < tpls.length - 1 ? '<button class="row link" data-action="move" data-d="1"><span class="row-label blue">Mover después en la rotación</span></button>' : ''}
          </div>
          <button class="btn destructive-text full" data-action="delete">Borrar plantilla</button>
        </div>`;
    };

    el.onchange = async (e) => {
      if (e.target.dataset.f === 'name') {
        t.name = e.target.value.trim() || t.name;
        await save();
        draw();
      }
    };
    el.onclick = async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const i = Number(b.closest('[data-i]')?.dataset.i);
      switch (b.dataset.action) {
        case 'sets':
          t.items[i].sets = Math.min(10, Math.max(1, t.items[i].sets + Number(b.dataset.d)));
          await save();
          return draw();
        case 'item-menu': {
          const act = await actionSheet({
            title: exMap.get(t.items[i].exerciseId)?.name,
            actions: [
              ...(i > 0 ? [{ text: 'Mover arriba', value: 'up' }] : []),
              ...(i < t.items.length - 1 ? [{ text: 'Mover abajo', value: 'down' }] : []),
              { text: 'Quitar de la plantilla', value: 'remove', destructive: true },
            ],
          });
          if (act === 'up' || act === 'down') {
            const j = act === 'up' ? i - 1 : i + 1;
            [t.items[i], t.items[j]] = [t.items[j], t.items[i]];
          } else if (act === 'remove') t.items.splice(i, 1);
          else return;
          await save();
          return draw();
        }
        case 'add': {
          const picked = await exercisePicker({ exclude: t.items.map((x) => x.exerciseId) });
          if (!picked) return;
          if (!exMap.has(picked)) exMap.set(picked, await db.get('exercises', picked));
          t.items.push({ exerciseId: picked, sets: 3, reps: 10 });
          await save();
          return draw();
        }
        case 'move': {
          const ti = tpls.indexOf(t);
          const tj = ti + Number(b.dataset.d);
          [tpls[ti], tpls[tj]] = [tpls[tj], tpls[ti]];
          tpls.forEach((x, k) => (x.order = k));
          await db.putMany('templates', tpls);
          toast('Orden actualizado');
          return draw();
        }
        case 'delete': {
          const ok = await confirmDialog({ title: `¿Borrar la plantilla "${t.name}"?`, message: 'Los entrenamientos que ya hiciste con ella no se borran.', confirmText: 'Borrar', destructive: true });
          if (!ok) return;
          await db.del('templates', t.id);
          toast('Plantilla borrada');
          return go('/ajustes/plantillas');
        }
      }
    };
    draw();
  },
};

// ---------- ejercicios ----------
export const exercises = {
  async render(el) {
    const list = (await db.getAll('exercises')).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const groups = {};
    for (const e of list.filter((x) => !x.archived)) (groups[e.muscle] ||= []).push(e);
    const archived = list.filter((x) => x.archived);
    const row = (e) => `<button class="row link" data-id="${e.id}"><span class="row-label">${esc(e.name)}</span><span class="row-value">${e.kind === 'bodyweight' ? 'corporal · ' : ''}${fmtKg(e.increment)} kg</span>${icons.chevron}</button>`;
    el.innerHTML = `
      <div class="page">
        ${backNav('#/ajustes', 'Ajustes')}
        <header class="page-head tight"><h1 class="large-title">Ejercicios</h1></header>
        <button class="btn full tinted" data-new>${icons.plus} Nuevo ejercicio</button>
        ${Object.keys(MUSCLES).filter((m) => groups[m]).map((m) => `<div class="group-title">${MUSCLES[m]}</div><div class="group">${groups[m].map(row).join('')}</div>`).join('')}
        ${archived.length ? `<div class="group-title">Archivados</div><div class="group">${archived.map(row).join('')}</div>` : ''}
      </div>`;
    el.onchange = null;
    el.onclick = async (e) => {
      if (e.target.closest('[data-new]')) {
        if (await exerciseEditSheet(null)) exercises.render(el);
        return;
      }
      const b = e.target.closest('[data-id]');
      if (!b) return;
      const ex = list.find((x) => x.id === b.dataset.id);
      if (await exerciseEditSheet(ex)) exercises.render(el);
    };
  },
};
