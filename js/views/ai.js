// Registro con palabras (IA opcional): escribir o dictar → revisar y corregir → guardar.
// Sin clave, sin red o si Gemini falla, el texto queda como "pendiente". Nada se guarda sin confirmar.
import * as db from '../db.js';
import { loadAll, saveInput, updateInput, saveAIEntries, inputMoment } from '../data.js';
import { go } from '../router.js';
import { esc, today, formatDate, dayLabel, fmtNum, fmtKg, parseNum, isValidDateKey } from '../util.js';
import { MEAL_SLOTS, MUSCLES } from '../defaults.js';
import { normalizeMacros } from '../nutrition.js';
import { getAIConfig, hasAIKey, interpretText, AIError } from '../ai.js';
import { icons, openSheet, confirmDialog, toast } from '../ui.js';

const STATUS = { pending: 'Pendiente', saved: 'Guardado', manual: 'Cargado a mano', discarded: 'Descartado' };
const EXAMPLES = [
  'Ayer hice piernas: sentadilla 4x8 con 80, prensa 3x12 con 160',
  'Lo de siempre de push pero con más peso en banca',
  'Almorcé milanesa con puré y una manzana',
  'Me pesé 79,8',
];

// ---------- hoja para escribir o dictar ----------
const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/**
 * Abre la hoja de captura. El texto se guarda siempre; si hay Gemini, pasa a la revisión.
 * Resuelve true si se guardó un texto (para refrescar la pantalla de origen).
 */
export function openCapture({ placeholder = EXAMPLES[0] } = {}) {
  const ai = hasAIKey();
  let rec = null;
  let saved = false;
  return new Promise((resolve) => openSheet({
    title: 'Contalo con palabras',
    doneText: ai ? 'Interpretar' : 'Guardar',
    body: `
      <textarea class="textarea capture" data-f="text" rows="5" placeholder="${esc(placeholder)}"></textarea>
      <div class="capture-bar">
        ${SR ? `<button class="chip" data-mic>${icons.mic} Dictar</button>` : `<span class="sub">${icons.mic} Para dictar, tocá el micrófono del teclado.</span>`}
      </div>
      <p class="hint">${ai
        ? 'Gemini lo interpreta y te muestra todo para revisar y corregir antes de guardar. Podés mezclar entrenamiento, comidas y peso.'
        : 'Gemini no está configurado: el texto queda guardado como <b>pendiente</b> para interpretarlo después (Ajustes → Registro con IA) o cargarlo a mano.'}</p>
      <div class="group-title">Ejemplos</div>
      <div class="examples">${EXAMPLES.map((x) => `<button class="example" data-example>${esc(x)}</button>`).join('')}</div>`,
    onMount(el) {
      const ta = el.querySelector('[data-f=text]');
      setTimeout(() => ta.focus(), 350);
      el.addEventListener('click', (e) => {
        const ex = e.target.closest('[data-example]');
        if (ex) { ta.value = ex.textContent; ta.focus(); return; }
        const mic = e.target.closest('[data-mic]');
        if (!mic) return;
        if (rec) { rec.stop(); return; }
        rec = new SR();
        rec.lang = 'es-AR';
        rec.interimResults = true;
        rec.continuous = true;
        const base = ta.value ? ta.value.replace(/\s*$/, ' ') : '';
        rec.onresult = (ev) => {
          let t = '';
          for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
          ta.value = base + t;
        };
        rec.onerror = (ev) => toast(ev.error === 'not-allowed' ? 'Permití el micrófono para dictar' : 'No se pudo dictar; probá con el micrófono del teclado');
        rec.onend = () => { rec = null; mic.classList.remove('on'); mic.innerHTML = `${icons.mic} Dictar`; };
        rec.start();
        mic.classList.add('on');
        mic.innerHTML = `${icons.mic} Escuchando… (tocá para parar)`;
      });
    },
    async onDone(el) {
      rec?.stop();
      const text = el.querySelector('[data-f=text]').value.trim();
      if (text.length < 3) { toast('Escribí qué hiciste o comiste'); return false; }
      const input = await saveInput(text);
      saved = true;
      if (ai) setTimeout(() => go('/ia/' + input.id), 60);
      else toast('Guardado como pendiente', { actionText: 'Ver', onAction: () => go('/textos') });
    },
    onClose: () => { rec?.stop(); resolve(saved && !ai); },
  }));
}

// ---------- revisión ----------
const drafts = new Map(); // inputId → { entries, warnings, questions } mientras se edita (también se guarda en input.draft)

function entryTitle(e) {
  if (e.type === 'meal') return `${MEAL_SLOTS[e.slot] || 'Comida'}${e.date !== today() ? ' · ' + formatDate(e.date) : ''}`;
  return { workout: 'Entrenamiento', bodyweight: 'Peso corporal' }[e.type];
}

/** Totales estimados de las comidas marcadas, por día. */
function mealTotalsHTML(entries) {
  const byDate = new Map();
  for (const e of entries) {
    if (e.type !== 'meal' || e.include === false) continue;
    const t = byDate.get(e.date) || { kcal: 0, protein: 0, carbs: 0, fat: 0, n: 0 };
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) t[k] += e[k] || 0;
    t.n++;
    byDate.set(e.date, t);
  }
  if (!byDate.size) return '';
  const many = byDate.size > 1;
  return [...byDate.entries()].sort().map(([d, t]) => `
    <div class="ai-total">
      <div class="ai-total-head">${many ? esc(dayLabel(d)) + ' · ' : ''}Total estimado de ${t.n} ${t.n === 1 ? 'comida' : 'comidas'}</div>
      <div class="ai-total-kcal">${fmtNum(Math.round(t.kcal), 0)} <span>kcal</span></div>
      <div class="sub">Proteína ${fmtNum(Math.round(t.protein), 0)} g · Carbohidratos ${fmtNum(Math.round(t.carbs), 0)} g · Grasas ${fmtNum(Math.round(t.fat), 0)} g</div>
    </div>`).join('');
}

function workoutHTML(e, i) {
  return `
    <div class="group">
      <label class="row"><span class="row-label">Nombre</span><input class="row-input" data-i="${i}" data-f="name" value="${esc(e.name)}"></label>
      <label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-i="${i}" data-f="date" value="${e.date}" max="${today()}"></label>
    </div>
    ${e.exercises.map((x, j) => `
      <div class="ai-ex">
        <div class="ai-ex-head">
          <div class="ai-ex-name">${esc(x.name)}${x.isNew ? ` <span class="pill new">nuevo · ${esc(MUSCLES[x.muscle] || 'Otro')}</span>` : ''}</div>
          <button class="link-btn small muted" data-act="del-ex" data-i="${i}" data-j="${j}">Quitar</button>
        </div>
        ${x.sets.map((s, k) => `
          <div class="ai-set">
            <span class="set-num">${k + 1}</span>
            <input class="ai-num" inputmode="decimal" data-i="${i}" data-j="${j}" data-k="${k}" data-f="weight" value="${fmtKg(s.weight)}" aria-label="Kilos"><span class="unit">kg</span>
            <span class="x">×</span>
            <input class="ai-num" inputmode="numeric" data-i="${i}" data-j="${j}" data-k="${k}" data-f="reps" value="${s.reps}" aria-label="Repeticiones"><span class="unit">reps</span>
            <button class="ai-del" data-act="del-set" data-i="${i}" data-j="${j}" data-k="${k}" aria-label="Quitar serie">×</button>
          </div>`).join('')}
        <button class="link-btn small" data-act="add-set" data-i="${i}" data-j="${j}">+ Serie</button>
      </div>`).join('')}
    ${e.exercises.some((x) => x.isNew) ? '<p class="hint">Los ejercicios marcados como "nuevo" se crean al guardar (después los podés editar en Ajustes → Ejercicios).</p>' : ''}`;
}

const numRow = (label, i, f, unit, v) => `
  <label class="row"><span class="row-label">${label}</span>
    <input class="row-input num-in" inputmode="decimal" data-i="${i}" data-f="${f}" value="${v == null ? '' : fmtNum(v, 1)}" placeholder="—"><span class="unit">${unit}</span></label>`;

function mealHTML(e, i) {
  const cell = (f, label, v) => `
    <label class="ai-macro"><span>${label}</span>
      <input class="ai-num" inputmode="decimal" data-i="${i}" data-f="${f}" value="${v == null ? '' : fmtNum(v, 0)}" placeholder="—"></label>`;
  return `
    <div class="ai-meal">
      <input class="ai-meal-name" data-i="${i}" data-f="name" value="${esc(e.name)}" aria-label="Qué comiste">
      ${e.portion ? `<div class="sub">${e.foodId ? 'De tus frecuentes' : 'Estimado para'}: ${esc(e.portion)}</div>` : e.foodId ? `<div class="sub">De tus frecuentes${e.qty ? ` (×${fmtNum(e.qty, 2)})` : ''}</div>` : ''}
      <div class="ai-macros">
        ${cell('kcal', 'kcal', e.kcal)}
        ${cell('protein', 'Proteína g', e.protein)}
        ${cell('carbs', 'Carbos g', e.carbs)}
        ${cell('fat', 'Grasas g', e.fat)}
      </div>
      <div class="ai-meal-meta">
        <select class="chip-select" data-i="${i}" data-f="slot" aria-label="Momento">${Object.entries(MEAL_SLOTS).map(([k, v]) => `<option value="${k}" ${k === e.slot ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <input type="date" class="chip-select" data-i="${i}" data-f="date" value="${e.date}" max="${today()}" aria-label="Fecha">
      </div>
    </div>`;
}

function bodyweightHTML(e, i) {
  return `
    <div class="group">
      ${numRow('Peso', i, 'kg', 'kg', e.kg)}
      <label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-i="${i}" data-f="date" value="${e.date}" max="${today()}"></label>
    </div>`;
}

function textCard(input) {
  const at = inputMoment(input);
  return `
    <div class="card quote-card">
      <div class="quote">“${esc(input.text)}”</div>
      <div class="sub">${esc(dayLabel(at.date))} · ${at.time}${input.status !== 'pending' ? ` · ${STATUS[input.status]}` : ''}</div>
    </div>`;
}

/** Valida y limpia lo editado. Devuelve { ok: [...], error } */
function checkEntries(entries) {
  const ok = [];
  for (const e of entries.filter((x) => x.include !== false)) {
    if (!isValidDateKey(e.date) || e.date > today()) return { error: `${entryTitle(e)}: elegí una fecha válida (hoy o antes).` };
    if (e.type === 'workout') {
      const exs = e.exercises.map((x) => ({ ...x, sets: x.sets.filter((s) => s.weight >= 0 && s.weight <= 500 && s.reps >= 1 && s.reps <= 100) })).filter((x) => x.sets.length);
      if (!exs.length) return { error: 'El entrenamiento no tiene series válidas.' };
      ok.push({ ...e, name: e.name.trim() || 'Entrenamiento', exercises: exs });
    } else if (e.type === 'meal') {
      const { kcalEstimated, ...m } = normalizeMacros(e);
      if (m.kcal == null) return { error: `${e.name || 'Comida'}: cargá las calorías o algún macro.` };
      if (m.kcal > 10000) return { error: `${e.name}: revisá las calorías.` };
      ok.push({ ...e, ...m, name: e.name.trim() || 'Comida' });
    } else if (e.type === 'bodyweight') {
      if (!(e.kg > 20 && e.kg < 400)) return { error: 'Revisá el peso corporal.' };
      ok.push(e);
    }
  }
  if (!ok.length) return { error: 'No hay nada marcado para guardar.' };
  return { ok };
}

export const review = {
  async render(el, { id }) {
    let [input, all] = await Promise.all([db.get('inputs', id), loadAll()]);
    // Siempre sobre la última versión del texto, para no pisar campos guardados antes (borrador, respuesta, error).
    const patch = async (p) => (input = await updateInput(input, p));
    if (!input) {
      el.innerHTML = `<div class="page"><div class="nav"><a class="nav-back" href="#/textos">${icons.back} Textos</a></div><p class="hint center">Este texto ya no existe.</p></div>`;
      return;
    }
    const back = `<div class="nav"><a class="nav-back" href="#/textos">${icons.back} Textos</a></div>`;
    const rerender = () => review.render(el, { id });

    // Ya resuelto: muestra el texto y qué se guardó.
    if (input.status !== 'pending') {
      const refs = input.savedRefs || [];
      const label = (r) => {
        if (r.store === 'sessions') { const s = all.sessions.find((x) => x.id === r.id); return s ? [`#/sesion/${s.id}`, `${s.name} · ${formatDate(s.date)}`] : null; }
        if (r.store === 'meals') { const m = all.meals.find((x) => x.id === r.id); return m ? [`#/comidas/${m.date}`, `${m.name} · ${formatDate(m.date)}`] : null; }
        if (r.store === 'bodyweight') { const b = all.bodyweight.find((x) => x.id === r.id); return b ? ['#/historial/peso', `${fmtKg(b.kg)} kg · ${formatDate(b.date)}`] : null; }
        return null;
      };
      const rows = refs.map(label).filter(Boolean);
      el.innerHTML = `
        <div class="page">${back}
          <header class="page-head tight"><h1 class="large-title">${STATUS[input.status]}</h1></header>
          ${textCard(input)}
          ${rows.length ? `<div class="group-title">Se guardó</div><div class="group">${rows.map(([href, t]) => `<a class="row link" href="${href}"><span class="row-label">${esc(t)}</span>${icons.chevron}</a>`).join('')}</div>` : ''}
          ${input.status !== 'saved' ? '<button class="btn full tinted" data-act="reopen">Volver a pendiente</button>' : ''}
          <button class="btn destructive-text full" data-act="delete">Borrar este texto</button>
          <p class="hint">Borrar el texto no borra lo que ya se guardó.</p>
        </div>`;
      el.onclick = async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'reopen') { await patch({ status: 'pending' }); rerender(); }
        if (b.dataset.act === 'delete') await deleteInputFlow(input);
      };
      return;
    }

    let draft = drafts.get(id) || input.draft || null;
    const ai = hasAIKey();

    const actionsHTML = (primary) => `
      ${primary}
      <button class="btn full tinted" data-act="edit-text">Editar el texto</button>
      <button class="btn full" data-act="manual">Ya lo cargué a mano</button>
      <button class="btn destructive-text full" data-act="delete">Borrar este texto</button>`;

    const draw = (state, extra = '') => {
      if (state === 'loading') {
        el.innerHTML = `<div class="page">${back}
          <header class="page-head tight"><h1 class="large-title">Revisar</h1></header>
          ${textCard(input)}
          <div class="ai-loading"><span class="spinner"></span> Interpretando con Gemini…</div></div>`;
        return;
      }
      if (state === 'error' || state === 'nokey') {
        el.innerHTML = `<div class="page">${back}
          <header class="page-head tight"><h1 class="large-title">Pendiente</h1></header>
          ${textCard(input)}
          <div class="card notice-card">
            ${state === 'nokey'
              ? '<b>Gemini no está configurado.</b> Podés agregar una clave gratis en Ajustes → Registro con IA, o cargarlo a mano.'
              : `<b>No se pudo interpretar.</b> ${esc(extra || input.error || '')}<br>El texto quedó guardado como pendiente.`}
          </div>
          ${actionsHTML(state === 'nokey' ? '<button class="btn primary full" data-act="settings">Configurar Gemini</button>' : '<button class="btn primary full" data-act="retry">Reintentar</button>')}
        </div>`;
        return;
      }
      // Revisión editable
      const n = draft.entries.filter((x) => x.include !== false).length;
      el.innerHTML = `<div class="page">${back}
        <header class="page-head tight"><h1 class="large-title">Revisar</h1><div class="subtitle">Corregí lo que haga falta. Nada se guarda hasta que toques Guardar.</div></header>
        ${textCard(input)}
        ${draft.questions.length ? `<div class="card notice-card info">${draft.questions.map((q) => `<div>• ${esc(q)}</div>`).join('')}</div>` : ''}
        ${draft.warnings.length ? `<div class="card notice-card warn">${draft.warnings.map((q) => `<div>• ${esc(q)}</div>`).join('')}</div>` : ''}
        <div data-totals>${mealTotalsHTML(draft.entries)}</div>
        ${draft.entries.some((x) => x.type === 'meal' && !x.foodId) ? '<p class="hint">Calorías y macros <b>estimados por Gemini</b> para porciones típicas. Si comiste más o menos, cambiá los números.</p>' : ''}
        ${draft.entries.map((e, i) => `
          <section class="ai-entry ${e.include === false ? 'off' : ''}">
            <label class="ai-entry-head">
              <span class="ai-kind" data-title="${i}">${esc(entryTitle(e))}</span>
              <input type="checkbox" class="switch" data-i="${i}" data-f="include" ${e.include === false ? '' : 'checked'} aria-label="Incluir">
            </label>
            <div class="ai-entry-body">
              ${e.type === 'workout' ? workoutHTML(e, i) : e.type === 'meal' ? mealHTML(e, i) : bodyweightHTML(e, i)}
            </div>
          </section>`).join('') || '<p class="hint center">No quedó nada para guardar.</p>'}
        <button class="btn primary big full" data-act="save" ${n ? '' : 'disabled'}>Guardar ${n} ${n === 1 ? 'registro' : 'registros'}</button>
        <button class="btn full tinted" data-act="retry">Volver a interpretar</button>
        <button class="btn full tinted" data-act="edit-text">Editar el texto</button>
        <button class="btn destructive-text full" data-act="delete">Borrar este texto</button>
      </div>`;
    };

    const interpret = async () => {
      if (!hasAIKey()) return draw('nokey');
      draw('loading');
      const at = inputMoment(input);
      try {
        const { raw, model, ...res } = await interpretText(input.text, { all, refDate: at.date, refTime: at.time });
        draft = { ...res, entries: res.entries.map((e) => ({ ...e, include: true })) };
        drafts.set(id, draft);
        // La respuesta cruda queda guardada para poder revisar qué devolvió Gemini si algo sale raro.
        await patch({ draft, error: null, model, rawResponse: raw });
        if (el.isConnected) draw('review');
      } catch (err) {
        const msg = err instanceof AIError ? err.message : 'Error inesperado: ' + (err?.message || err);
        if (!(err instanceof AIError)) console.error(err);
        await patch({ error: msg });
        if (el.isConnected) draw('error', msg);
      }
    };

    // Al abrir: si ya hay borrador se revisa; si falló antes, se muestra el error (reintentar es a pedido).
    if (draft) draw('review');
    else if (!ai) draw('nokey');
    else if (input.error) draw('error');
    else interpret();

    const persist = () => { drafts.set(id, draft); patch({ draft }); };

    el.onchange = (e) => {
      const t = e.target;
      if (!draft || t.dataset.i == null) return;
      const entry = draft.entries[Number(t.dataset.i)];
      const f = t.dataset.f;
      if (f === 'include') { entry.include = t.checked; persist(); return draw('review'); }
      if (t.dataset.k != null) {
        const s = entry.exercises[Number(t.dataset.j)].sets[Number(t.dataset.k)];
        const v = parseNum(t.value);
        if (f === 'weight') s.weight = v == null ? s.weight : Math.max(0, v);
        if (f === 'reps') s.reps = v == null ? s.reps : Math.round(v);
        t.value = f === 'weight' ? fmtKg(s.weight) : s.reps;
      } else if (['kcal', 'protein', 'fat', 'carbs', 'kg'].includes(f)) {
        const v = parseNum(t.value);
        entry[f] = v == null || v < 0 ? null : v;
      } else {
        entry[f] = t.value;
      }
      // Actualiza en el lugar (sin redibujar, para no perder el campo que el dedo está tocando).
      const title = el.querySelector(`[data-title="${t.dataset.i}"]`);
      if (title) title.textContent = entryTitle(entry);
      const totals = el.querySelector('[data-totals]');
      if (totals) totals.innerHTML = mealTotalsHTML(draft.entries);
      persist();
    };

    el.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const i = Number(b.dataset.i), j = Number(b.dataset.j), k = Number(b.dataset.k);
      switch (b.dataset.act) {
        case 'retry': drafts.delete(id); draft = null; return interpret();
        case 'settings': return go('/ajustes');
        case 'del-set': draft.entries[i].exercises[j].sets.splice(k, 1); if (!draft.entries[i].exercises[j].sets.length) draft.entries[i].exercises.splice(j, 1); persist(); return draw('review');
        case 'del-ex': draft.entries[i].exercises.splice(j, 1); persist(); return draw('review');
        case 'add-set': {
          const sets = draft.entries[i].exercises[j].sets;
          sets.push({ ...(sets[sets.length - 1] || { weight: 0, reps: 10 }) });
          persist();
          return draw('review');
        }
        case 'edit-text': {
          const text = await editTextSheet(input.text);
          if (text == null || text === input.text) return;
          drafts.delete(id);
          await patch({ text, draft: null, error: null });
          return rerender();
        }
        case 'manual': {
          await patch({ status: 'manual', draft: null });
          drafts.delete(id);
          toast('Marcado como cargado a mano');
          return go('/textos');
        }
        case 'delete': return deleteInputFlow(input);
        case 'save': {
          // Toma lo que esté escrito en el campo con foco aunque no haya disparado "change".
          document.activeElement?.blur?.();
          const { ok, error } = checkEntries(draft.entries);
          if (error) return toast(error);
          b.disabled = true;
          try {
            await saveAIEntries(input, ok, getAIConfig().model);
          } catch (err) {
            b.disabled = false;
            console.error(err);
            return toast('No se pudo guardar: ' + (err?.message || err));
          }
          drafts.delete(id);
          const counts = ok.reduce((a, x) => ({ ...a, [x.type]: (a[x.type] || 0) + 1 }), {});
          toast('Guardado: ' + [
            counts.workout && `${counts.workout} ${counts.workout === 1 ? 'entrenamiento' : 'entrenamientos'}`,
            counts.meal && `${counts.meal} ${counts.meal === 1 ? 'comida' : 'comidas'}`,
            counts.bodyweight && `${counts.bodyweight} ${counts.bodyweight === 1 ? 'pesaje' : 'pesajes'}`,
          ].filter(Boolean).join(', '));
          const only = ok.every((x) => x.type === ok[0].type);
          if (only && ok[0].type === 'meal') return go(ok[0].date === today() ? '/comidas' : `/comidas/${ok[0].date}`);
          return go('/');
        }
      }
    };
  },
};

function editTextSheet(text) {
  return new Promise((resolve) => {
    let out = null;
    openSheet({
      title: 'Editar texto',
      doneText: 'Listo',
      body: `<textarea class="textarea capture" data-f="text" rows="6">${esc(text)}</textarea>`,
      onMount: (el) => setTimeout(() => el.querySelector('textarea').focus(), 350),
      onDone(el) {
        const v = el.querySelector('textarea').value.trim();
        if (v.length < 3) { toast('El texto está vacío'); return false; }
        out = v;
      },
      onClose: () => resolve(out),
    });
  });
}

async function deleteInputFlow(input) {
  const ok = await confirmDialog({
    title: '¿Borrar este texto?',
    message: input.status === 'saved' ? 'Lo que ya se guardó no se borra.' : 'El texto pendiente se pierde.',
    confirmText: 'Borrar',
    destructive: true,
  });
  if (!ok) return;
  await db.del('inputs', input.id);
  drafts.delete(input.id);
  toast('Texto borrado');
  go('/textos');
}

// ---------- lista de textos ----------
export const list = {
  async render(el) {
    const inputs = (await db.getAll('inputs')).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const pending = inputs.filter((x) => x.status === 'pending');
    const rest = inputs.filter((x) => x.status !== 'pending').slice(0, 60);
    const row = (x) => {
      const at = inputMoment(x);
      return `
        <a class="row link" href="#/ia/${x.id}">
          <div class="row-main"><div class="row-label">${esc(x.text)}</div>
            <div class="sub">${esc(dayLabel(at.date))} · ${at.time}${x.status === 'pending' && x.error ? ' · no se pudo interpretar' : x.status === 'pending' && x.draft ? ' · listo para revisar' : ''}</div></div>
          ${x.status !== 'pending' ? `<span class="row-value">${STATUS[x.status]}</span>` : ''}${icons.chevron}
        </a>`;
    };
    el.innerHTML = `
      <div class="page">
        <div class="nav"><a class="nav-back" href="#/">${icons.back} Inicio</a></div>
        <header class="page-head tight"><h1 class="large-title">Textos</h1>
          <div class="subtitle">Todo lo que escribiste o dictaste, con fecha y hora.</div></header>
        <button class="btn full tinted" data-act="new">${icons.sparkle} Contalo con palabras</button>
        ${pending.length ? `<div class="group-title">Pendientes</div><div class="group">${pending.map(row).join('')}</div>
          <p class="hint">${hasAIKey() ? 'Tocá uno para interpretarlo y revisarlo.' : 'Configurá Gemini en Ajustes para interpretarlos, o cargalos a mano y marcalos como hechos.'}</p>` : ''}
        ${rest.length ? `<div class="group-title">Anteriores</div><div class="group">${rest.map(row).join('')}</div>` : ''}
        ${inputs.length ? '' : '<p class="hint center">Todavía no escribiste nada. Podés contar tu entrenamiento o tus comidas con tus palabras.</p>'}
      </div>`;
    el.onclick = async (e) => {
      if (e.target.closest('[data-act=new]') && (await openCapture())) list.render(el);
    };
  },
};
