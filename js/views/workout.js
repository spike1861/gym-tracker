// Entrenar / detalle de sesión: registro rápido de series con precarga, steppers y descanso.
import * as db from '../db.js';
import { loadAll, getSettings, exMapOf, activeSessionOf, makeSets, finishSession, deleteSession } from '../data.js';
import { go } from '../router.js';
import { esc, today, dayLabel, formatDate, fmtKg, fmtNum, parseNum, roundTo, isValidDateKey, nowISO, daysBetween, durationText } from '../util.js';
import { suggestRestart, PROJECTION } from '../projection.js';
import { indexByExercise, lastFromIndex, prefillSets, summarizeSets, kgText, sessionStats, makeBodyweightLookup } from '../calc.js';
import { MUSCLES } from '../defaults.js';
import { icons, openSheet, actionSheet, confirmDialog, toast, selectOnFocus } from '../ui.js';
import { startRest, unlockAudio, stopRest } from '../timer.js';
import { startTilesHTML, startFlow, startPastSheet, exercisePicker } from './shared.js';
import { openCapture } from './ai.js';

let elapsedTimer = null;
export function destroy() {
  clearInterval(elapsedTimer);
}

export async function render(el, params = {}) {
  const all = await loadAll();
  const session = params.id ? all.sessions.find((s) => s.id === params.id) : activeSessionOf(all.sessions);

  if (!session) {
    if (params.id) {
      el.innerHTML = `<div class="page"><div class="nav"><a class="nav-back" href="#/historial">${icons.back} Historial</a></div><p class="hint center">Este entrenamiento ya no existe.</p></div>`;
      return;
    }
    return renderStart(el, all);
  }

  const settings = await getSettings();
  const ctx = {
    session,
    exMap: exMapOf(all.exercises),
    sets: all.sets.filter((s) => s.sessionId === session.id),
    idx: indexByExercise(all.sets, all.sessions),
    bw: makeBodyweightLookup(all.bodyweight),
  };
  const fromHistory = !!params.id;
  const ui = { expanded: undefined, selected: null };

  // ---------- helpers ----------
  const isActive = () => session.status === 'active';
  const exerciseIds = () => {
    const ids = [...(session.exerciseIds || [])];
    for (const s of ctx.sets) if (!ids.includes(s.exerciseId)) ids.push(s.exerciseId);
    return ids;
  };
  const exOf = (id) => ctx.exMap.get(id) || { id, name: 'Ejercicio borrado', muscle: 'otro', kind: 'weight', increment: 2.5 };
  const setsOf = (exId) => ctx.sets.filter((s) => s.exerciseId === exId).sort((a, b) => a.order - b.order);
  const lastOf = (exId) => lastFromIndex(ctx.idx, exId, session);
  const getSet = (id) => ctx.sets.find((s) => s.id === id);
  const firstUndoneEx = (after = null) => {
    const ids = exerciseIds();
    const start = after ? ids.indexOf(after) + 1 : 0;
    return [...ids.slice(start), ...ids.slice(0, start)].find((id) => setsOf(id).some((s) => !s.done)) ?? null;
  };
  const selectedIn = (exId) => {
    const list = setsOf(exId);
    const sel = list.find((s) => s.id === ui.selected);
    if (sel) return sel;
    return isActive() ? list.find((s) => !s.done) ?? null : null;
  };
  /** Si hace más de 4 semanas que no hacés el ejercicio: peso sugerido para retomar (o null). */
  const restartFor = (exId) => {
    const last = lastOf(exId);
    if (!last || !isActive()) return null;
    const days = daysBetween(last.session.date, session.date);
    if (days <= PROJECTION.gapDays) return null;
    const r = suggestRestart(last.sets, days, exOf(exId).increment || 2.5);
    const undone = setsOf(exId).filter((s) => !s.done);
    // Solo mientras las series sin marcar sigan más pesadas que lo sugerido (si ya bajaste el peso, no insiste).
    if (!r || !undone.length || Math.max(...undone.map((s) => s.weight)) <= r.weight) return null;
    return r;
  };
  const saveSet = (s) => db.put('sets', s);
  const saveSession = () => db.put('sessions', session);

  if (ui.expanded === undefined) ui.expanded = isActive() ? firstUndoneEx() : null;

  // ---------- render ----------
  function elapsedText() {
    const min = Math.max(0, Math.round((Date.now() - new Date(session.startedAt)) / 60000));
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  }

  function draw() {
    const st = sessionStats(ctx.sets, ctx.exMap, ctx.bw(session.date));
    const live = isActive() && session.date === today();
    el.innerHTML = `
      <div class="page workout">
        <div class="nav">
          ${fromHistory ? `<button class="nav-back" data-action="back">${icons.back} Historial</button>` : '<span></span>'}
          <div class="nav-right">
            <button class="nav-btn icon" data-action="session-menu" aria-label="Opciones">${icons.more}</button>
            ${isActive() ? '<button class="nav-btn bold" data-action="finish">Terminar</button>' : ''}
          </div>
        </div>
        <header class="page-head tight">
          <h1 class="large-title">${esc(session.name)}</h1>
          <div class="subtitle">
            ${esc(dayLabel(session.date))}${live ? ` · <span data-elapsed>${elapsedText()}</span>` : ''}
            · ${st.sets} ${st.sets === 1 ? 'serie' : 'series'}${st.volume ? ` · ${fmtNum(st.volume, 0)} kg` : ''}
            ${isActive() ? '' : ''}
          </div>
        </header>
        ${session.note ? `<button class="card note-card" data-action="note">${esc(session.note)}</button>` : ''}
        ${exerciseIds().map(cardHTML).join('') || '<p class="hint center">Agregá el primer ejercicio.</p>'}
        <button class="btn full tinted add-ex" data-action="add-exercise">${icons.plus} Agregar ejercicio</button>
        ${isActive() ? '<button class="btn primary big full" data-action="finish">Terminar entrenamiento</button>' : ''}
        ${isActive() ? '' : '<button class="btn destructive-text full" data-action="delete-session">Borrar entrenamiento</button>'}
      </div>`;
  }

  function cardHTML(exId) {
    const ex = exOf(exId);
    const list = setsOf(exId);
    const done = list.filter((s) => s.done);
    const last = lastOf(exId);
    const expanded = ui.expanded === exId;
    const lastTxt = last
      ? `Última (${formatDate(last.session.date, { weekday: false })}): ${summarizeSets(last.sets, ex)}`
      : 'Primera vez: elegí el peso';
    const allDone = list.length > 0 && done.length === list.length;
    const badge = allDone
      ? `<span class="badge done">${icons.check}</span>`
      : `<span class="badge">${done.length}/${list.length}</span>`;
    const sub = expanded ? lastTxt : done.length ? summarizeSets(done, ex) : lastTxt;
    const sel = expanded ? selectedIn(exId) : null;
    const undone = list.filter((s) => !s.done);
    const restart = expanded ? restartFor(exId) : null;
    return `
      <section class="card ex-card ${expanded ? 'expanded' : ''} ${allDone ? 'complete' : ''}" data-ex="${exId}">
        <button class="ex-head" data-action="toggle">
          <div class="ex-titles">
            <div class="ex-name">${esc(ex.name)}</div>
            <div class="ex-sub">${esc(sub)}</div>
          </div>
          ${badge}
        </button>
        ${expanded && restart ? `
          <div class="restart">
            <div class="restart-text">Última vez hace ${durationText(restart.daysOff)}. Para retomar: <b>${esc(kgText(restart.weight, ex))}</b> (≈${Math.round(restart.factor * 100)}%).</div>
            <button class="chip accent" data-action="restart">Usar</button>
          </div>` : ''}
        ${expanded ? `
          <div class="set-list">
            ${list.map((s, i) => setRowHTML(s, i, ex, sel)).join('')}
          </div>
          <div class="card-foot">
            ${last && undone.length ? '<button class="chip accent" data-action="same">= Igual que la última vez</button>' : ''}
            <button class="chip" data-action="add-set">${icons.plus} Serie</button>
            <button class="chip icon" data-action="ex-menu" aria-label="Opciones del ejercicio">${icons.more}</button>
          </div>` : ''}
      </section>`;
  }

  function setRowHTML(s, i, ex, sel) {
    const isSel = sel && sel.id === s.id;
    return `
      <button class="set-row ${s.done ? 'done' : ''} ${isSel ? 'selected' : ''}" data-action="select" data-set="${s.id}">
        <span class="set-num">${i + 1}</span>
        <span class="set-val">${esc(kgText(s.weight, ex))}<span class="x">×</span>${s.reps}</span>
        <span class="set-state">${s.done ? icons.check : ''}</span>
      </button>
      ${isSel ? editorHTML(s, i, ex) : ''}`;
  }

  function editorHTML(s, i, ex) {
    const inc = ex.increment || settings.defaultIncrement;
    const nSets = setsOf(ex.id).length;
    return `
      <div class="editor" data-set="${s.id}">
        <div class="stepper">
          <button class="step" data-action="w" data-d="-1">−${fmtKg(inc)}</button>
          <label class="step-val"><input class="num" data-field="weight" type="text" inputmode="decimal" enterkeyhint="done" value="${fmtKg(s.weight)}" aria-label="Peso"><span class="unit">${ex.kind === 'bodyweight' ? 'kg extra' : 'kg'}</span></label>
          <button class="step" data-action="w" data-d="1">+${fmtKg(inc)}</button>
        </div>
        <div class="stepper">
          <button class="step" data-action="r" data-d="-1">−1</button>
          <label class="step-val"><input class="num" data-field="reps" type="text" inputmode="numeric" pattern="[0-9]*" enterkeyhint="done" value="${s.reps}" aria-label="Repeticiones"><span class="unit">reps</span></label>
          <button class="step" data-action="r" data-d="1">+1</button>
        </div>
        ${s.done
          ? `<div class="editor-actions">
               <button class="btn" data-action="uncomplete">Desmarcar</button>
               <button class="btn destructive-text" data-action="delete-set">Borrar serie</button>
             </div>`
          : `<button class="btn success big full" data-action="complete">${icons.check} Serie ${i + 1} hecha</button>
             ${nSets > 1 ? '<button class="link-btn center small" data-action="delete-set">Quitar esta serie</button>' : ''}`}
      </div>`;
  }

  function scrollToEx(exId) {
    requestAnimationFrame(() => el.querySelector(`[data-ex="${exId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // ---------- acciones ----------
  async function addExercise(exId) {
    if (exerciseIds().includes(exId)) return;
    const values = prefillSets(lastOf(exId), { sets: 3, reps: 10 });
    const sets = makeSets(session.id, exId, values);
    session.exerciseIds = [...exerciseIds(), exId];
    await saveSession();
    await db.putMany('sets', sets);
    ctx.sets.push(...sets);
    ui.expanded = exId;
    ui.selected = null;
    draw();
    scrollToEx(exId);
  }

  async function finish() {
    const done = ctx.sets.filter((s) => s.done).length;
    const undone = ctx.sets.length - done;
    if (!done) {
      const ok = await confirmDialog({
        title: 'No marcaste ninguna serie',
        message: 'Si terminás ahora, el entrenamiento se descarta.',
        confirmText: 'Descartar',
        destructive: true,
      });
      if (!ok) return;
      await deleteSession(session.id);
      stopRest();
      toast('Entrenamiento descartado');
      return go('/');
    }
    const ok = await confirmDialog({
      title: '¿Terminar entrenamiento?',
      message: `${done} ${done === 1 ? 'serie guardada' : 'series guardadas'}.` + (undone ? ` Las ${undone} sin marcar no se guardan.` : ''),
      confirmText: 'Terminar',
    });
    if (!ok) return;
    await finishSession(session, ctx.sets);
    stopRest();
    const st = sessionStats(ctx.sets.filter((s) => s.done), ctx.exMap, ctx.bw(session.date));
    toast(`Guardado · ${st.sets} series · ${fmtNum(st.volume, 0)} kg`);
    go('/sesion/' + session.id);
  }

  async function sessionMenu() {
    const act = await actionSheet({
      title: session.name,
      actions: [
        { text: 'Cambiar fecha', value: 'date' },
        { text: 'Cambiar nombre', value: 'name' },
        { text: session.note ? 'Editar nota' : 'Agregar nota', value: 'note' },
        { text: isActive() ? 'Descartar entrenamiento' : 'Borrar entrenamiento', value: 'delete', destructive: true },
      ],
    });
    if (act === 'date') editField('date');
    else if (act === 'name') editField('name');
    else if (act === 'note') editField('note');
    else if (act === 'delete') deleteThis();
  }

  function editField(field) {
    const body = {
      date: `<div class="group"><label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-f="v" value="${session.date}" max="${today()}"></label></div>`,
      name: `<div class="group"><label class="row"><span class="row-label">Nombre</span><input class="row-input" data-f="v" value="${esc(session.name)}"></label></div>`,
      note: `<textarea class="textarea" data-f="v" rows="5" placeholder="Cómo te sentiste, molestias, máquina ocupada…">${esc(session.note || '')}</textarea>`,
    }[field];
    openSheet({
      title: { date: 'Fecha', name: 'Nombre', note: 'Nota' }[field],
      doneText: 'Guardar',
      body,
      onMount: (b) => setTimeout(() => b.querySelector('[data-f=v]').focus(), 350),
      async onDone(b) {
        const v = b.querySelector('[data-f=v]').value.trim();
        if (field === 'date' && (!isValidDateKey(v) || v > today())) { toast('Fecha inválida'); return false; }
        if (field === 'name' && !v) { toast('Poné un nombre'); return false; }
        session[field] = v;
        await saveSession();
        draw();
      },
    });
  }

  async function deleteThis() {
    const done = ctx.sets.filter((s) => s.done).length;
    const ok = await confirmDialog({
      title: isActive() ? '¿Descartar este entrenamiento?' : '¿Borrar este entrenamiento?',
      message: done ? `Se borran ${done} ${done === 1 ? 'serie' : 'series'} de ${dayLabel(session.date).toLowerCase()}. No se puede deshacer.` : 'No tiene series marcadas.',
      confirmText: 'Borrar',
      destructive: true,
    });
    if (!ok) return;
    await deleteSession(session.id);
    if (isActive()) stopRest();
    toast('Entrenamiento borrado');
    go(fromHistory ? '/historial' : '/');
  }

  async function exerciseMenu(exId) {
    const ids = exerciseIds();
    const i = ids.indexOf(exId);
    const done = setsOf(exId).filter((s) => s.done).length;
    const act = await actionSheet({
      title: exOf(exId).name,
      actions: [
        ...(i > 0 ? [{ text: 'Mover arriba', value: 'up' }] : []),
        ...(i < ids.length - 1 ? [{ text: 'Mover abajo', value: 'down' }] : []),
        { text: 'Quitar de este entrenamiento', value: 'remove', destructive: true },
      ],
    });
    if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      session.exerciseIds = ids;
      await saveSession();
      draw();
    } else if (act === 'remove') {
      if (done) {
        const ok = await confirmDialog({ title: `¿Quitar ${exOf(exId).name}?`, message: `Se borran ${done} ${done === 1 ? 'serie marcada' : 'series marcadas'}.`, confirmText: 'Quitar', destructive: true });
        if (!ok) return;
      }
      const rm = setsOf(exId);
      await db.delMany('sets', rm.map((s) => s.id));
      ctx.sets = ctx.sets.filter((s) => s.exerciseId !== exId);
      session.exerciseIds = ids.filter((x) => x !== exId);
      await saveSession();
      if (ui.expanded === exId) ui.expanded = null;
      draw();
    }
  }

  el.onclick = async (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const card = b.closest('[data-ex]');
    const exId = card?.dataset.ex;
    const setId = b.closest('[data-set]')?.dataset.set;
    const s = setId ? getSet(setId) : null;
    const ex = exId ? exOf(exId) : null;

    switch (b.dataset.action) {
      case 'start': return startFlow(b.dataset.id);
      case 'start-past': return startPastSheet(all);
      case 'back': return go('/historial');
      case 'finish': return finish();
      case 'session-menu': return sessionMenu();
      case 'note': return editField('note');
      case 'delete-session': return deleteThis();
      case 'add-exercise': {
        const picked = await exercisePicker({ exclude: exerciseIds() });
        if (picked) {
          ctx.exMap = exMapOf(await db.getAll('exercises'));
          await addExercise(picked);
        }
        return;
      }
      case 'toggle':
        ui.expanded = ui.expanded === exId ? null : exId;
        ui.selected = null;
        draw();
        if (ui.expanded) scrollToEx(exId);
        return;
      case 'select':
        ui.selected = ui.selected === setId && s.done ? null : setId;
        return draw();
      case 'w': {
        const inc = ex.increment || settings.defaultIncrement;
        await setWeight(s, roundTo(Math.max(0, (Number(s.weight) || 0) + Number(b.dataset.d) * inc), 0.05));
        return draw();
      }
      case 'r':
        s.reps = Math.max(0, (Number(s.reps) || 0) + Number(b.dataset.d));
        await saveSet(s);
        return draw();
      case 'complete': return complete(s, ex);
      case 'uncomplete':
        s.done = false;
        s.doneAt = null;
        await saveSet(s);
        return draw();
      case 'delete-set': return deleteSet(s, ex);
      case 'same': return sameAsLast(exId);
      case 'restart': {
        const r = restartFor(exId);
        if (!r) return;
        const undone = setsOf(exId).filter((x) => !x.done);
        // Serie i sin marcar ← serie i de la última vez × factor (las extra toman el peso sugerido).
        const doneCount = setsOf(exId).length - undone.length;
        undone.forEach((x, i) => { x.weight = r.sets[doneCount + i]?.weight ?? r.weight; });
        await db.putMany('sets', undone);
        toast(`Pesos ajustados para retomar`);
        return draw();
      }
      case 'add-set': {
        const list = setsOf(exId);
        const base = list[list.length - 1] || prefillSets(lastOf(exId))[0];
        const [ns] = makeSets(session.id, exId, [{ weight: base.weight, reps: base.reps }], (list[list.length - 1]?.order ?? -1) + 1);
        await saveSet(ns);
        ctx.sets.push(ns);
        ui.selected = ns.id;
        return draw();
      }
      case 'ex-menu': return exerciseMenu(exId);
    }
  };

  /** Cambia el peso; si la serie no está hecha, lo propaga a las siguientes sin hacer. */
  async function setWeight(s, w) {
    s.weight = w;
    const changed = [s];
    if (!s.done) {
      for (const o of setsOf(s.exerciseId)) if (o.order > s.order && !o.done && o.weight !== w) { o.weight = w; changed.push(o); }
    }
    await db.putMany('sets', changed);
  }

  async function complete(s, ex) {
    unlockAudio();
    s.done = true;
    s.doneAt = nowISO();
    await saveSet(s);
    const next = setsOf(ex.id).find((o) => !o.done);
    if (next) {
      ui.selected = next.id;
    } else {
      ui.selected = null;
      const nx = isActive() ? firstUndoneEx(ex.id) : null;
      ui.expanded = nx;
      if (nx) scrollToEx(nx);
    }
    if (isActive() && session.date === today()) startRest(ex.restSec || settings.restSec);
    draw();
  }

  async function deleteSet(s, ex) {
    if (s.done) {
      const i = setsOf(ex.id).indexOf(s) + 1;
      const ok = await confirmDialog({ title: `¿Borrar la serie ${i}?`, message: `${kgText(s.weight, ex)} × ${s.reps} de ${ex.name}`, confirmText: 'Borrar', destructive: true });
      if (!ok) return;
    }
    await db.del('sets', s.id);
    ctx.sets = ctx.sets.filter((o) => o.id !== s.id);
    ui.selected = null;
    draw();
  }

  async function sameAsLast(exId) {
    const last = lastOf(exId);
    if (!last) return;
    const list = setsOf(exId);
    const changed = [];
    let order = (list[list.length - 1]?.order ?? -1) + 1;
    last.sets.forEach((ls, i) => {
      const cur = list[i];
      if (cur && cur.done) return;
      if (cur) {
        Object.assign(cur, { weight: ls.weight, reps: ls.reps, done: true, doneAt: nowISO() });
        changed.push(cur);
      } else {
        const [ns] = makeSets(session.id, exId, [{ weight: ls.weight, reps: ls.reps, done: true }], order++);
        ctx.sets.push(ns);
        changed.push(ns);
      }
    });
    await db.putMany('sets', changed);
    ui.selected = null;
    const nx = firstUndoneEx(exId);
    ui.expanded = nx && nx !== exId ? nx : null;
    toast(`${exOf(exId).name}: igual que la última vez`);
    draw();
    if (ui.expanded) scrollToEx(ui.expanded);
  }

  // Inputs: se guardan al confirmar (blur / Listo), sin redibujar mientras se escribe.
  el.onchange = async (e) => {
    const inp = e.target.closest('input.num');
    if (!inp) return;
    const s = getSet(inp.closest('[data-set]')?.dataset.set);
    if (!s) return;
    const v = parseNum(inp.value);
    if (inp.dataset.field === 'weight') {
      if (v == null || v < 0 || v > 1000) { toast('Peso inválido'); return draw(); }
      await setWeight(s, roundTo(v, 0.01));
    } else {
      if (v == null || v < 0 || v > 200) { toast('Reps inválidas'); return draw(); }
      s.reps = Math.round(v);
      await saveSet(s);
    }
    draw();
  };
  el.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('input.num')) e.target.blur();
  };
  selectOnFocus(el);

  draw();
  clearInterval(elapsedTimer);
  if (isActive()) {
    elapsedTimer = setInterval(() => {
      const sp = el.querySelector('[data-elapsed]');
      if (sp) sp.textContent = elapsedText();
    }, 30000);
  }
}

function renderStart(el, all) {
  el.innerHTML = `
    <div class="page">
      <header class="page-head"><h1 class="large-title">Entrenar</h1></header>
      <div class="section-title">¿Qué toca hoy?</div>
      ${startTilesHTML(all)}
      <button class="link-btn center" data-action="ai">${icons.sparkle} Contar un entrenamiento con palabras</button>
    </div>`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    if (b.dataset.action === 'start') startFlow(b.dataset.id);
    if (b.dataset.action === 'start-past') startPastSheet(all);
    if (b.dataset.action === 'ai') openCapture({ placeholder: 'Ej: ayer hice piernas, sentadilla 4x8 con 80 y prensa 3x12 con 160' });
  };
  el.onchange = null;
}
