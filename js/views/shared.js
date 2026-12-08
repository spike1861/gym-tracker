// Piezas compartidas entre vistas: empezar entrenamiento, peso corporal, selector y editor de ejercicios.
import * as db from '../db.js';
import { loadAll, startSession, finishSession, activeSessionOf, saveBodyweight } from '../data.js';
import { go } from '../router.js';
import { esc, today, addDays, formatDate, fmtKg, parseNum, isValidDateKey, timeHM, uid } from '../util.js';
import { suggestNextTemplate, lastDateForTemplate } from '../calc.js';
import { MUSCLES } from '../defaults.js';
import { icons, openSheet, actionSheet, confirmDialog, toast, selectOnFocus } from '../ui.js';

// ---------- empezar entrenamiento ----------
export function startTilesHTML(all) {
  const suggested = suggestNextTemplate(all.sessions, all.templates);
  const tiles = all.templates.map((t) => {
    const last = lastDateForTemplate(all.sessions, t.id);
    return `
      <button class="tpl-tile ${t.id === suggested ? 'suggested' : ''}" data-action="start" data-id="${t.id}">
        ${t.id === suggested ? '<span class="tpl-badge">Sugerido</span>' : ''}
        <span class="tpl-name">${esc(t.name)}</span>
        <span class="tpl-meta">${last ? 'Última: ' + formatDate(last, { weekday: false }) : `${t.items.length} ejercicios`}</span>
      </button>`;
  });
  tiles.push(`
    <button class="tpl-tile free" data-action="start" data-id="">
      <span class="tpl-name">Libre</span>
      <span class="tpl-meta">Elegís los ejercicios</span>
    </button>`);
  return `<div class="tpl-grid">${tiles.join('')}</div>
    <button class="link-btn center" data-action="start-past">Cargar un entrenamiento de otro día</button>`;
}

/** Empieza (o retoma) un entrenamiento. Maneja el caso de que ya haya uno en curso. */
export async function startFlow(templateId, date = today()) {
  const all = await loadAll();
  const active = activeSessionOf(all.sessions);
  if (active) {
    const doneCount = all.sets.filter((s) => s.sessionId === active.id && s.done).length;
    const choice = await actionSheet({
      title: `Tenés "${active.name}" en curso`,
      message: `${doneCount} series marcadas · ${formatDate(active.date)}`,
      actions: [
        { text: 'Seguir con el que está en curso', value: 'continue' },
        { text: doneCount ? 'Terminarlo y empezar el nuevo' : 'Descartarlo y empezar el nuevo', value: 'replace' },
      ],
    });
    if (!choice) return;
    if (choice === 'continue') return go('/entrenar');
    const sets = all.sets.filter((s) => s.sessionId === active.id);
    if (doneCount) await finishSession(active, sets);
    else {
      await db.delMany('sets', sets.map((s) => s.id));
      await db.del('sessions', active.id);
    }
  }
  await startSession({ templateId: templateId || null, date });
  go('/entrenar');
}

export function startPastSheet(all) {
  let tplId = all.templates[0]?.id ?? '';
  const chips = () =>
    [...all.templates.map((t) => [t.id, t.name]), ['', 'Libre']]
      .map(([id, name]) => `<button class="chip ${id === tplId ? 'on' : ''}" data-tpl="${id}">${esc(name)}</button>`)
      .join('');
  openSheet({
    title: 'Otro día',
    doneText: 'Empezar',
    body: `
      <div class="group">
        <label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-f="date" value="${addDays(today(), -1)}" max="${today()}"></label>
      </div>
      <div class="group-title">Rutina</div>
      <div class="chips" data-chips>${chips()}</div>
      <p class="hint">Se precarga con lo que hiciste la vez anterior a esa fecha. Tocá "Igual que la última vez" en cada ejercicio para cargarlo en un toque.</p>`,
    onMount(el) {
      el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-tpl]');
        if (!c) return;
        tplId = c.dataset.tpl;
        el.querySelector('[data-chips]').innerHTML = chips();
      });
    },
    async onDone(el) {
      const date = el.querySelector('[data-f=date]').value;
      if (!isValidDateKey(date) || date > today()) {
        toast('Elegí una fecha válida (hoy o antes)');
        return false;
      }
      setTimeout(() => startFlow(tplId, date), 50);
    },
  });
}

// ---------- peso corporal ----------
/** Hoja para registrar o editar un peso. Resuelve true si guardó o borró. */
export function bodyweightSheet(entry = null, lastKg = null) {
  const isNew = !entry;
  const e = entry || { kg: lastKg ?? '', date: today(), time: timeHM(), note: '' };
  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: isNew ? 'Peso corporal' : 'Editar peso',
      doneText: 'Guardar',
      body: `
        <div class="bw-input">
          <button class="step round" data-d="-0.1">−</button>
          <label class="bw-val"><input class="num big" data-f="kg" type="text" inputmode="decimal" value="${e.kg === '' ? '' : fmtKg(e.kg)}" placeholder="0"><span>kg</span></label>
          <button class="step round" data-d="0.1">+</button>
        </div>
        <div class="group">
          <label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-f="date" value="${e.date}" max="${today()}"></label>
          <label class="row"><span class="row-label">Nota</span><input type="text" class="row-input" data-f="note" value="${esc(e.note || '')}" placeholder="Opcional"></label>
        </div>
        ${isNew ? '' : '<button class="btn destructive-text full" data-del>Borrar este registro</button>'}`,
      onMount(el, close) {
        selectOnFocus(el);
        const kgIn = el.querySelector('[data-f=kg]');
        el.addEventListener('click', async (ev) => {
          const step = ev.target.closest('[data-d]');
          if (step) {
            const v = parseNum(kgIn.value) ?? lastKg ?? 70;
            kgIn.value = fmtKg(Math.max(0, Math.round((v + Number(step.dataset.d)) * 10) / 10));
          }
          if (ev.target.closest('[data-del]')) {
            const ok = await confirmDialog({ title: '¿Borrar este peso?', message: `${fmtKg(e.kg)} kg · ${formatDate(e.date)}`, confirmText: 'Borrar', destructive: true });
            if (!ok) return;
            await db.del('bodyweight', e.id);
            changed = true;
            toast('Peso borrado');
            close();
          }
        });
        if (isNew) setTimeout(() => kgIn.focus(), 350);
      },
      async onDone(el) {
        const kg = parseNum(el.querySelector('[data-f=kg]').value);
        const date = el.querySelector('[data-f=date]').value;
        if (!(kg > 20 && kg < 400)) { toast('Ingresá un peso válido'); return false; }
        if (!isValidDateKey(date)) { toast('Fecha inválida'); return false; }
        await saveBodyweight({ ...e, id: e.id || uid(), kg, date, note: el.querySelector('[data-f=note]').value.trim() });
        changed = true;
        toast(`Peso guardado: ${fmtKg(kg)} kg`);
      },
      onClose: () => resolve(changed),
    });
  });
}

// ---------- selector de ejercicios ----------
/** Resuelve el id del ejercicio elegido (o creado), o null. */
export function exercisePicker({ exclude = [] } = {}) {
  return new Promise(async (resolve) => {
    const all = await db.getAll('exercises');
    let picked = null;
    let q = '';
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const list = () => {
      const nq = norm(q);
      const visible = all
        .filter((e) => !e.archived && !exclude.includes(e.id))
        .filter((e) => !nq || norm(e.name).includes(nq) || (e.aliases || []).some((a) => norm(a).includes(nq)))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      const groups = {};
      for (const e of visible) (groups[e.muscle] ||= []).push(e);
      const html = Object.keys(MUSCLES)
        .filter((m) => groups[m])
        .map((m) => `<div class="group-title">${MUSCLES[m]}</div><div class="group">${groups[m].map((e) => `<button class="row link" data-ex="${e.id}"><span class="row-label">${esc(e.name)}</span>${e.kind === 'bodyweight' ? '<span class="row-value">corporal</span>' : ''}</button>`).join('')}</div>`)
        .join('');
      return html || `<p class="hint center">No hay ejercicios con "${esc(q)}".</p>`;
    };
    openSheet({
      title: 'Agregar ejercicio',
      body: `
        <div class="search"><input type="search" placeholder="Buscar" data-q autocomplete="off"></div>
        <button class="btn full tinted" data-new>${icons.plus} Crear ejercicio nuevo</button>
        <div data-list>${list()}</div>`,
      onMount(el, close) {
        el.querySelector('[data-q]').addEventListener('input', (e) => {
          q = e.target.value;
          el.querySelector('[data-list]').innerHTML = list();
        });
        el.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-ex]');
          if (b) { picked = b.dataset.ex; return close(); }
          if (e.target.closest('[data-new]')) {
            const created = await exerciseEditSheet(null, { name: q });
            if (created) { picked = created.id; close(); }
          }
        });
      },
      onClose: () => resolve(picked),
    });
  });
}

// ---------- editor de ejercicio ----------
const INCREMENTS = [0.5, 1, 1.25, 2, 2.5, 5, 10];
const RESTS = [0, 45, 60, 75, 90, 120, 150, 180, 240, 300];
const restLabel = (s) => (s ? (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s / 60} min`) : 'Por defecto');

/** Crear (exercise=null) o editar un ejercicio. Resuelve el ejercicio guardado o null. */
export function exerciseEditSheet(exercise, { name = '' } = {}) {
  const isNew = !exercise;
  const e = exercise || { id: 'ex-' + uid(), name, muscle: 'pecho', kind: 'weight', increment: 2.5, restSec: null, aliases: [], archived: false };
  return new Promise(async (resolve) => {
    let result = null;
    const usedSets = isNew ? 0 : (await db.getByIndex('sets', 'exerciseId', e.id)).length;
    openSheet({
      title: isNew ? 'Nuevo ejercicio' : 'Editar ejercicio',
      doneText: 'Guardar',
      body: `
        <div class="group">
          <label class="row"><span class="row-label">Nombre</span><input class="row-input" data-f="name" value="${esc(e.name)}" placeholder="Ej: Remo en máquina" autocomplete="off"></label>
          <label class="row"><span class="row-label">Grupo</span><select class="row-input" data-f="muscle">${Object.entries(MUSCLES).map(([k, v]) => `<option value="${k}" ${k === e.muscle ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="row"><span class="row-label">Tipo</span><select class="row-input" data-f="kind"><option value="weight" ${e.kind === 'weight' ? 'selected' : ''}>Con peso</option><option value="bodyweight" ${e.kind === 'bodyweight' ? 'selected' : ''}>Peso corporal (+ lastre)</option></select></label>
          <label class="row"><span class="row-label">Saltos de peso</span><select class="row-input" data-f="increment">${INCREMENTS.map((i) => `<option value="${i}" ${i === e.increment ? 'selected' : ''}>${fmtKg(i)} kg</option>`).join('')}</select></label>
          <label class="row"><span class="row-label">Descanso</span><select class="row-input" data-f="restSec">${RESTS.map((s) => `<option value="${s}" ${s === (e.restSec || 0) ? 'selected' : ''}>${restLabel(s)}</option>`).join('')}</select></label>
        </div>
        <div class="group">
          <label class="row"><span class="row-label">Otros nombres</span><input class="row-input" data-f="aliases" value="${esc((e.aliases || []).join(', '))}" placeholder="banca, press plano" autocomplete="off"></label>
        </div>
        <p class="hint">Otros nombres separados por coma. Sirven para buscar y para el registro con IA.</p>
        ${isNew ? '' : `
          <div class="group">
            <label class="row"><span class="row-label">Archivado</span><input type="checkbox" class="switch" data-f="archived" ${e.archived ? 'checked' : ''}></label>
          </div>
          <p class="hint">Archivado: no aparece al elegir ejercicios, pero su historial se conserva.</p>
          ${usedSets ? `<p class="hint">Tiene ${usedSets} series registradas, por eso no se puede borrar (podés archivarlo).</p>` : '<button class="btn destructive-text full" data-del>Borrar ejercicio</button>'}`}`,
      onMount(el, close) {
        el.addEventListener('click', async (ev) => {
          if (!ev.target.closest('[data-del]')) return;
          const ok = await confirmDialog({ title: `¿Borrar "${e.name}"?`, message: 'No tiene series registradas. Se quita también de las plantillas.', confirmText: 'Borrar', destructive: true });
          if (!ok) return;
          const tpls = await db.getAll('templates');
          for (const t of tpls) {
            if (t.items.some((i) => i.exerciseId === e.id)) await db.put('templates', { ...t, items: t.items.filter((i) => i.exerciseId !== e.id) });
          }
          await db.del('exercises', e.id);
          toast('Ejercicio borrado');
          result = { ...e, deleted: true };
          close();
        });
        if (isNew) setTimeout(() => el.querySelector('[data-f=name]').focus(), 350);
      },
      async onDone(el) {
        const f = (k) => el.querySelector(`[data-f=${k}]`);
        const nm = f('name').value.trim();
        if (!nm) { toast('Poné un nombre'); return false; }
        const others = (await db.getAll('exercises')).filter((x) => x.id !== e.id && x.name.toLowerCase() === nm.toLowerCase());
        if (others.length) { toast('Ya hay un ejercicio con ese nombre'); return false; }
        const saved = {
          ...e,
          name: nm,
          muscle: f('muscle').value,
          kind: f('kind').value,
          increment: Number(f('increment').value),
          restSec: Number(f('restSec').value) || null,
          aliases: f('aliases').value.split(',').map((s) => s.trim()).filter(Boolean),
          archived: isNew ? false : f('archived').checked,
        };
        result = await db.put('exercises', saved);
      },
      onClose: () => resolve(result),
    });
  });
}
