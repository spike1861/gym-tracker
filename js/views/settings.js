// Ajustes: descanso, incrementos, plantillas, ejercicios, backup y almacenamiento.
import * as db from '../db.js';
import { getSettings, saveSettings, loadAll } from '../data.js';
import { go } from '../router.js';
import { esc, fmtKg, fmtSize, formatDate, uid } from '../util.js';
import { MUSCLES } from '../defaults.js';
import { icons, actionSheet, confirmDialog, toast, openSheet } from '../ui.js';
import { exercisePicker, exerciseEditSheet } from './shared.js';
import { exportBackupFlow, exportCSVFlow, importFlow, snapshotsFlow } from './backup-ui.js';
import { APP_VERSION } from '../version.js';
import { getAIConfig, setAIConfig, listModels, pickModel, DEFAULT_MODEL, AIError, cleanKey, looksLikeKey } from '../ai.js';

const REST_OPTIONS = [45, 60, 75, 90, 105, 120, 150, 180, 240];
const INC_OPTIONS = [0.5, 1, 1.25, 2, 2.5, 5];
const secLabel = (s) => (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s / 60} min`);

const backNav = (href, label) => `<div class="nav"><a class="nav-back" href="${href}">${icons.back} ${esc(label)}</a></div>`;

// ---------- IA (opcional) ----------
function aiKeySheet() {
  const cfg = getAIConfig();
  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: 'Clave de Gemini',
      doneText: 'Guardar',
      body: `
        <div class="group">
          <label class="row"><input class="row-input left" data-f="key" type="text" value="${esc(cfg.key)}" placeholder="Pegá la clave acá" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        </div>
        <div class="capture-bar"><button class="chip" data-test>Probar la clave</button><span class="sub" data-status></span></div>
        <div class="group-title">Cómo conseguirla (gratis)</div>
        <ol class="steps">
          <li>En Safari, entrá a <b>aistudio.google.com</b> con tu cuenta de Google.</li>
          <li>Tocá <b>Get API key</b> → <b>Create API key</b>.</li>
          <li>Copiala y pegala acá arriba. Puede empezar con <b>AIza</b> o con <b>AQ.</b>; las dos sirven.</li>
        </ol>
        <p class="hint">Si la sacaste de la consola de Google Cloud (no de AI Studio), ese proyecto tiene que tener activada la <b>Generative Language API</b>. Lo más simple es crearla en AI Studio.</p>
        <p class="hint">El plan gratuito tiene un límite de usos por minuto y por día: para registrar tus entrenamientos y comidas alcanza de sobra. Google puede usar lo que se manda en el plan gratuito para mejorar sus productos.</p>
        ${cfg.key ? '<button class="btn destructive-text full" data-clear>Borrar la clave</button>' : ''}`,
      onMount(el, close) {
        const status = el.querySelector('[data-status]');
        el.addEventListener('click', async (e) => {
          if (e.target.closest('[data-test]')) {
            const key = cleanKey(el.querySelector('[data-f=key]').value);
            if (!key) { status.textContent = 'Pegá una clave primero'; return; }
            status.textContent = 'Probando…';
            try {
              const models = await listModels(key);
              // Si el modelo configurado no está disponible para esta clave, se elige el mejor que sí.
              let note = '';
              if (models.length && !models.some((m) => m.id === getAIConfig().model)) {
                const best = pickModel(models);
                if (best) { setAIConfig({ model: best }); changed = true; note = ` · modelo: ${esc(best)}`; }
              }
              status.innerHTML = `<span class="green">Funciona</span> · ${models.length} modelos disponibles${note}`;
            } catch (err) {
              status.textContent = err instanceof AIError ? err.message : 'No se pudo probar';
            }
          }
          if (e.target.closest('[data-clear]')) {
            const ok = await confirmDialog({ title: '¿Borrar la clave?', message: 'La app sigue funcionando igual; lo que escribas queda como pendiente.', confirmText: 'Borrar', destructive: true });
            if (!ok) return;
            setAIConfig({ key: '' });
            changed = true;
            toast('Clave borrada');
            close();
          }
        });
      },
      onDone(el) {
        const key = cleanKey(el.querySelector('[data-f=key]').value);
        if (key && !looksLikeKey(key)) { toast('Eso no parece una clave de Gemini'); return false; }
        setAIConfig({ key });
        changed = true;
        toast(key ? 'Clave guardada en este teléfono' : 'Clave borrada');
      },
      onClose: () => resolve(changed),
    });
  });
}

function aiModelSheet() {
  const cfg = getAIConfig();
  return new Promise((resolve) => {
    let changed = false;
    let models = [];
    const listHTML = () => (models.length
      ? `<div class="group">${models.map((m) => `<button class="row link" data-model="${esc(m.id)}"><span class="row-label">${esc(m.id)}${m.id === pickModel(models) ? ' <span class="pill">recomendado</span>' : ''}</span>${m.id === cfg.model ? icons.check : ''}</button>`).join('')}</div>`
      : '');
    openSheet({
      title: 'Modelo de Gemini',
      doneText: 'Guardar',
      body: `
        <div class="group">
          <label class="row"><input class="row-input left" data-f="model" type="text" value="${esc(cfg.model)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        </div>
        <p class="hint">Recomendado: <b>${DEFAULT_MODEL}</b> (siempre el "flash" más nuevo, rápido y con plan gratuito). Si un modelo deja de existir, la app elige otro disponible sola.</p>
        <div data-list>${cfg.key ? '<p class="hint">Buscando modelos disponibles…</p>' : '<p class="hint">Con la clave configurada se listan los modelos disponibles.</p>'}</div>`,
      async onMount(el) {
        const box = el.querySelector('[data-list]');
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-model]');
          if (!b) return;
          el.querySelector('[data-f=model]').value = b.dataset.model;
          cfg.model = b.dataset.model;
          box.innerHTML = '<div class="group-title">Disponibles</div>' + listHTML();
        });
        if (!cfg.key) return;
        try {
          models = await listModels(cfg.key);
          box.innerHTML = models.length ? '<div class="group-title">Disponibles</div>' + listHTML() : '<p class="hint">No se encontraron modelos.</p>';
        } catch (err) {
          box.innerHTML = `<p class="hint">${esc(err instanceof AIError ? err.message : 'No se pudieron listar los modelos.')}</p>`;
        }
      },
      onDone(el) {
        const model = el.querySelector('[data-f=model]').value.trim();
        if (!/^[\w.-]+$/.test(model)) { toast('Nombre de modelo inválido'); return false; }
        setAIConfig({ model });
        changed = true;
        toast('Modelo guardado');
      },
      onClose: () => resolve(changed),
    });
  });
}

// ---------- principal ----------
export const main = {
  async render(el) {
    const [settings, all, lastBackupAt, storage, snaps] = await Promise.all([
      getSettings(), loadAll(), db.getMeta('lastBackupAt'), db.storageInfo(), db.listSnapshots().catch(() => []),
    ]);
    const ai = getAIConfig();
    const pending = all.inputs.filter((x) => x.status === 'pending').length;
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

        <div class="group-title">Registro con IA (opcional)</div>
        <div class="group">
          <button class="row link" data-action="ai-key"><span class="row-label">Clave de Gemini</span><span class="row-value">${ai.key ? '••••' + esc(ai.key.slice(-4)) : 'No configurada'}</span>${icons.chevron}</button>
          <button class="row link" data-action="ai-model"><span class="row-label">Modelo</span><span class="row-value">${esc(ai.model)}</span>${icons.chevron}</button>
          <a class="row link" href="#/textos"><span class="row-label">Textos registrados</span><span class="row-value">${pending ? `${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}` : all.inputs.length}</span>${icons.chevron}</a>
        </div>
        <p class="hint">Todo funciona sin esto. Con una clave gratis de Gemini podés contar lo que hiciste con tus palabras y la app lo interpreta; siempre te muestra el resultado para confirmar. El texto y tus datos de referencia (ejercicios, últimos entrenamientos, frecuentes) se mandan a Google. La clave queda solo en este teléfono y no va en los backups.</p>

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
        case 'ai-key': return rerender(await aiKeySheet());
        case 'ai-model': return rerender(await aiModelSheet());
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
