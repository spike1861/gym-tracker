// Comidas: totales del día, frecuentes en un toque, lista editable y administración de frecuentes.
import * as db from '../db.js';
import { loadAll, getSettings, saveSettings, saveMeal, addFoodMeal, saveLearnedFood } from '../data.js';
import { go } from '../router.js';
import { esc, today, addDays, dayLabel, formatDate, longDate, fmtNum, parseNum, isValidDateKey, timeHM, uid } from '../util.js';
import { MEAL_SLOTS } from '../defaults.js';
import { sumMacros, scaleFood, normalizeMacros, slotForTime, sortFoods, rankFoods, learnedFoods } from '../nutrition.js';
import { icons, openSheet, actionSheet, confirmDialog, toast, selectOnFocus } from '../ui.js';
import { openCapture } from './ai.js';

// Colores fijos por macro (paleta de las gráficas; la proteína es violeta en todos lados, el azul es el peso).
export const MACRO_COLORS = { protein: '#9887ef', carbs: '#00a888', fat: '#d28e05' };
const MACROS = [
  ['protein', 'Proteína', 'P'],
  ['carbs', 'Carbohidratos', 'C'],
  ['fat', 'Grasas', 'G'],
];

const n0 = (v) => fmtNum(v, 0);
const n1 = (v) => fmtNum(v, 1);
const valOrEmpty = (v) => (v == null ? '' : fmtNum(v, 1));

/** "P 30 g · C 40 g · G 10 g" (solo lo que está cargado). */
export function macroLine(m) {
  return MACROS.filter(([k]) => m[k] != null).map(([k, , s]) => `${s} ${n1(m[k])} g`).join(' · ');
}

function totalsCard(t, settings, hasMeals) {
  const kcalFromP = 4 * t.protein, kcalFromC = 4 * t.carbs, kcalFromF = 9 * t.fat;
  const sum = kcalFromP + kcalFromC + kcalFromF;
  const bar = sum > 0
    ? `<div class="macro-bar" role="img" aria-label="Reparto de calorías por macro">
        ${[['protein', kcalFromP], ['carbs', kcalFromC], ['fat', kcalFromF]].map(([k, v]) => (v > 0 ? `<i style="--c:${MACRO_COLORS[k]};flex:${v}"></i>` : '')).join('')}
      </div>`
    : '';
  const goal = (value, target, unit) =>
    target
      ? `<div class="goal"><div class="goal-bar"><i style="width:${Math.min(100, (value / target) * 100)}%"></i></div><div class="sub">de ${n0(target)} ${unit}</div></div>`
      : '';
  return `
    <button class="card nut-card" data-action="targets" aria-label="Totales del día. Tocá para cambiar objetivos">
      <div class="nut-top">
        <div>
          <div class="tile-label">Calorías</div>
          <div class="big-num ${hasMeals ? '' : 'muted'}">${hasMeals ? n0(t.kcal) : '—'}<small> kcal</small></div>
          ${goal(t.kcal, settings.kcalTarget, 'kcal')}
        </div>
        <div>
          <div class="tile-label">Proteína</div>
          <div class="big-num ${hasMeals ? '' : 'muted'}">${hasMeals ? n0(t.protein) : '—'}<small> g</small></div>
          ${goal(t.protein, settings.proteinTarget, 'g')}
        </div>
      </div>
      ${bar}
      ${hasMeals ? `<div class="legend">${MACROS.map(([k, label]) => `<span class="legend-item"><i class="key rect" style="--c:${MACRO_COLORS[k]}"></i>${label} ${n1(t[k])} g</span>`).join('')}</div>` : ''}
    </button>`;
}

function foodTile(f) {
  return `
    <button class="food-tile${f.learned ? ' learned' : ''}" data-action="quick" data-id="${esc(f.id)}">
      <span class="food-name">${esc(f.name)}</span>
      <span class="food-meta">${f.kcal != null ? n0(f.kcal) + ' kcal' : ''}${f.protein != null ? ` · ${n1(f.protein)} g P` : ''}</span>
      <span class="food-portion">${f.learned ? `<span class="food-tag">sugerida</span> ` : ''}${esc(f.portion || '')}</span>
    </button>`;
}

function mealRows(meals) {
  const bySlot = new Map(Object.keys(MEAL_SLOTS).map((k) => [k, []]));
  for (const m of meals) (bySlot.get(m.slot) || bySlot.get('snack')).push(m);
  return [...bySlot.entries()]
    .filter(([, list]) => list.length)
    .map(([slot, list]) => {
      list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      const t = sumMacros(list);
      return `
        <div class="group-title split"><span>${MEAL_SLOTS[slot]}</span><span>${n0(t.kcal)} kcal</span></div>
        <div class="group">${list.map((m) => `
          <button class="row link" data-action="edit" data-id="${m.id}">
            <div class="row-main">
              <div class="row-label">${esc(m.name)}${m.qty && m.qty !== 1 ? ` <span class="muted">×${fmtNum(m.qty, 2)}</span>` : ''}</div>
              <div class="sub">${[macroLine(m), m.time].filter(Boolean).join(' · ')}</div>
            </div>
            <span class="row-value">${m.kcal != null ? n0(m.kcal) + ' kcal' : '—'}</span>${icons.chevron}
          </button>`).join('')}
        </div>`;
    })
    .join('');
}

// ---------- pantalla principal ----------
export const main = {
  async render(el, params = {}) {
    const date = isValidDateKey(params.date) && params.date <= today() ? params.date : today();
    const [all, settings] = await Promise.all([loadAll(), getSettings()]);
    const dayMeals = all.meals.filter((m) => m.date === date);
    const t = sumMacros(dayMeals);
    // Frecuentes guardadas + sugeridas (comidas que repetiste), por uso más reciente según lo que comés de verdad.
    const learned = learnedFoods({ meals: all.meals, foods: all.foods, today: today(), hidden: settings.hiddenLearned || [] });
    const candidates = sortFoods([...rankFoods(all.foods, all.meals), ...learned]);
    // El orden se fija al entrar a la pantalla: así las fichas no se mueven bajo el dedo al sumar varias seguidas.
    if (!el._foodOrder) el._foodOrder = candidates.map((f) => f.id);
    const pos = (f) => { const i = el._foodOrder.indexOf(f.id); return i < 0 ? 1e6 : i; };
    const foods = candidates.sort((a, b) => pos(a) - pos(b));
    const isToday = date === today();
    const href = (d) => (d === today() ? '#/comidas' : `#/comidas/${d}`);

    el.innerHTML = `
      <div class="page">
        <header class="page-head head-row">
          <div>
            <div class="eyebrow">${esc(longDate(date))}</div>
            <h1 class="large-title">Comidas</h1>
          </div>
          <button class="head-icon" data-action="menu" aria-label="Más opciones">${icons.more}</button>
        </header>

        <div class="day-nav">
          <a class="day-arrow" href="${href(addDays(date, -1))}" aria-label="Día anterior">${icons.back}</a>
          <label class="day-label">
            <span>${esc(dayLabel(date))}</span>
            <input type="date" data-action="pick" value="${date}" max="${today()}" aria-label="Elegir fecha">
          </label>
          ${isToday ? '<span class="day-arrow off"></span>' : `<a class="day-arrow fwd" href="${href(addDays(date, 1))}" aria-label="Día siguiente">${icons.back}</a>`}
        </div>

        ${totalsCard(t, settings, dayMeals.length > 0)}

        <div class="section-title split">
          <span>Frecuentes</span>
          <a class="link-btn" href="#/comidas/frecuentes">Editar</a>
        </div>
        <div class="food-grid">
          ${foods.slice(0, 8).map(foodTile).join('')}
          <button class="food-tile add" data-action="add">${icons.plus}<span class="food-name">Otra comida</span></button>
        </div>
        ${foods.length > 8 ? `<button class="link-btn center" data-action="more-foods">Ver todas las frecuentes (${foods.length})</button>` : ''}
        <button class="link-btn center" data-action="ai">${icons.sparkle} Describir con palabras</button>
        <p class="hint">Un toque en una frecuente la suma ${isToday ? 'ahora' : 'a este día'}. Las <b>sugeridas</b> son comidas que repetiste: al usarlas quedan como frecuentes. Tocá una comida registrada para cambiar la cantidad o los valores.</p>

        ${dayMeals.length
          ? `<div class="section-title">Registradas</div>${mealRows(dayMeals)}`
          : `<p class="hint center">${isToday ? 'Todavía no registraste nada hoy.' : 'No hay comidas registradas este día.'}</p>`}
      </div>`;

    const rerender = () => main.render(el, params);
    el.querySelector('[data-action=pick]').onchange = (e) => {
      const d = e.target.value;
      if (isValidDateKey(d) && d <= today()) go(d === today() ? '/comidas' : `/comidas/${d}`);
    };
    el.onclick = async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b || b.dataset.action === 'pick') return;
      switch (b.dataset.action) {
        case 'quick': {
          let food = all.foods.find((f) => f.id === b.dataset.id);
          const sugg = !food && learned.find((f) => f.id === b.dataset.id);
          if (!food && !sugg) return;
          b.classList.add('pulse');
          let created = null;
          if (sugg) {
            // Una sugerida se guarda como frecuente al usarla (y toma su lugar en la grilla).
            food = created = await saveLearnedFood(sugg, all.foods.length);
            el._foodOrder = el._foodOrder.map((id) => (id === sugg.id ? food.id : id));
          }
          const meal = await addFoodMeal(food, { date });
          rerender();
          toast(`${food.name}: +${n0(meal.kcal ?? 0)} kcal${created ? ' · guardada en frecuentes' : ''}`, {
            actionText: 'Deshacer',
            onAction: async () => {
              await db.del('meals', meal.id);
              if (created) {
                await db.del('foods', created.id);
                el._foodOrder = el._foodOrder.map((id) => (id === created.id ? sugg.id : id));
              } else await db.put('foods', food); // vuelve a como estaba (usos y última vez)
              rerender();
            },
          });
          return;
        }
        case 'more-foods': {
          const id = await actionSheet({ title: 'Agregar frecuente', actions: foods.map((f) => ({ text: f.name, value: f.id })) });
          let food = id && all.foods.find((f) => f.id === id);
          const sugg = id && !food && learned.find((f) => f.id === id);
          if (sugg) food = await saveLearnedFood(sugg, all.foods.length);
          if (food) { await addFoodMeal(food, { date }); toast(`Agregado: ${food.name}`); rerender(); }
          return;
        }
        case 'add':
          if (await mealSheet({ date, foods: all.foods })) rerender();
          return;
        case 'ai':
          return openCapture({ placeholder: 'Ej: almorcé milanesa con puré y a la tarde un yogur con banana' });
        case 'edit': {
          const meal = all.meals.find((m) => m.id === b.dataset.id);
          if (meal && (await mealSheet({ meal, date, foods: all.foods }))) rerender();
          return;
        }
        case 'targets':
          if (await targetsSheet(settings)) rerender();
          return;
        case 'menu': {
          const v = await actionSheet({
            actions: [
              { text: 'Objetivos diarios', value: 'targets' },
              { text: 'Editar frecuentes', value: 'foods' },
              ...(isToday ? [] : [{ text: 'Ir a hoy', value: 'today' }]),
            ],
          });
          if (v === 'targets' && (await targetsSheet(settings))) rerender();
          if (v === 'foods') go('/comidas/frecuentes');
          if (v === 'today') go('/comidas');
        }
      }
    };
  },
};

// ---------- hoja: agregar / editar comida ----------
const numRow = (label, f, unit, v, placeholder = '') => `
  <label class="row"><span class="row-label">${label}</span>
    <input class="row-input num-in" data-f="${f}" type="text" inputmode="decimal" value="${valOrEmpty(v)}" placeholder="${placeholder}" data-select>
    <span class="unit">${unit}</span></label>`;

const readMacros = (el) => {
  const get = (f) => parseNum(el.querySelector(`[data-f=${f}]`).value);
  return { kcal: get('kcal'), protein: get('protein'), fat: get('fat'), carbs: get('carbs') };
};
const writeMacros = (el, m) => {
  for (const f of ['kcal', 'protein', 'fat', 'carbs']) el.querySelector(`[data-f=${f}]`).value = f === 'kcal' ? (m.kcal == null ? '' : String(m.kcal)) : valOrEmpty(m[f]);
};
const badMacros = (m) => (m.kcal != null && (m.kcal < 0 || m.kcal > 10000)) || ['protein', 'fat', 'carbs'].some((k) => m[k] != null && (m[k] < 0 || m[k] > 1000));

/** Resuelve true si guardó o borró. */
export function mealSheet({ meal = null, date = today(), foods = [] } = {}) {
  const isNew = !meal;
  const time = meal?.time || timeHM();
  const m = meal || { date, time, slot: slotForTime(time), name: '', kcal: null, protein: null, fat: null, carbs: null, qty: null, foodId: null };
  let food = foods.find((f) => f.id === m.foodId) || null;
  let qty = m.qty || 1;

  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: isNew ? 'Otra comida' : 'Editar comida',
      doneText: 'Guardar',
      body: `
        <div class="group">
          <label class="row"><span class="row-label">Qué</span><input class="row-input" data-f="name" type="text" value="${esc(m.name)}" placeholder="Ej: milanesa con puré" autocomplete="off"></label>
        </div>
        <div class="chips suggest" data-suggest></div>
        <div class="group" data-qty-group ${food ? '' : 'hidden'}>
          <div class="row"><div class="row-main"><div class="row-label">Porciones</div><div class="sub" data-portion>${esc(food?.portion || '')}</div></div>
            <div class="mini-stepper"><button data-q="-0.5" aria-label="Menos">−</button><span data-qv>${fmtNum(qty, 2)}</span><button data-q="0.5" aria-label="Más">+</button></div></div>
        </div>
        <div class="group-title" data-vtitle>Valores${food ? ' (total)' : ''}</div>
        <div class="group">
          ${numRow('Calorías', 'kcal', 'kcal', m.kcal, 'auto')}
          ${numRow('Proteína', 'protein', 'g', m.protein)}
          ${numRow('Carbohidratos', 'carbs', 'g', m.carbs)}
          ${numRow('Grasas', 'fat', 'g', m.fat)}
        </div>
        <p class="hint">Cargá lo que sepas. Si dejás las calorías vacías se calculan con los macros (4 · 4 · 9).</p>
        <div class="group-title">Cuándo</div>
        <div class="group">
          <label class="row"><span class="row-label">Momento</span>
            <select class="row-input" data-f="slot">${Object.entries(MEAL_SLOTS).map(([k, v]) => `<option value="${k}" ${k === m.slot ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="row"><span class="row-label">Fecha</span><input type="date" class="row-input" data-f="date" value="${m.date}" max="${today()}"></label>
          <label class="row"><span class="row-label">Hora</span><input type="time" class="row-input" data-f="time" value="${m.time || ''}"></label>
        </div>
        ${isNew ? `
          <div class="group" data-savefood-group ${food ? 'hidden' : ''}>
            <label class="row"><span class="row-label">Guardar como frecuente</span><input type="checkbox" class="switch" data-f="savefood"></label>
          </div>` : '<button class="btn destructive-text full" data-del>Borrar esta comida</button>'}`,
      onMount(el, close) {
        selectOnFocus(el);
        const nameIn = el.querySelector('[data-f=name]');
        const sugg = el.querySelector('[data-suggest]');
        const setFood = (f) => {
          food = f;
          qty = 1;
          el.querySelector('[data-qty-group]').hidden = !f;
          el.querySelector('[data-savefood-group]')?.toggleAttribute('hidden', !!f);
          el.querySelector('[data-vtitle]').textContent = f ? 'Valores (total)' : 'Valores';
          if (f) {
            nameIn.value = f.name;
            el.querySelector('[data-portion]').textContent = f.portion || '';
            el.querySelector('[data-qv]').textContent = '1';
            writeMacros(el, scaleFood(f, 1));
          }
          sugg.innerHTML = '';
        };
        const suggest = () => {
          if (!isNew) return;
          const q = nameIn.value.trim().toLowerCase();
          const list = q.length < 2 ? [] : foods.filter((f) => [f.name, ...(f.aliases || [])].some((s) => s.toLowerCase().includes(q))).slice(0, 4);
          sugg.innerHTML = list.map((f) => `<button class="chip" data-food="${f.id}">${esc(f.name)}</button>`).join('');
        };
        nameIn.addEventListener('input', () => {
          if (food && nameIn.value.trim() !== food.name) setFood(null);
          suggest();
        });
        el.addEventListener('click', async (ev) => {
          const chip = ev.target.closest('[data-food]');
          if (chip) return setFood(foods.find((f) => f.id === chip.dataset.food));
          const q = ev.target.closest('[data-q]');
          if (q && food) {
            qty = Math.max(0.5, Math.min(20, qty + Number(q.dataset.q)));
            el.querySelector('[data-qv]').textContent = fmtNum(qty, 2);
            writeMacros(el, scaleFood(food, qty));
            return;
          }
          if (ev.target.closest('[data-del]')) {
            const ok = await confirmDialog({ title: '¿Borrar esta comida?', message: `${m.name} · ${formatDate(m.date)}`, confirmText: 'Borrar', destructive: true });
            if (!ok) return;
            await db.del('meals', m.id);
            changed = true;
            toast('Comida borrada');
            close();
          }
        });
        if (isNew) setTimeout(() => nameIn.focus(), 350);
      },
      async onDone(el) {
        const name = el.querySelector('[data-f=name]').value.trim();
        const raw = readMacros(el);
        const d = el.querySelector('[data-f=date]').value;
        if (!name) { toast('Poné qué comiste'); return false; }
        if (raw.kcal == null && raw.protein == null && raw.fat == null && raw.carbs == null) { toast('Cargá al menos las calorías o un macro'); return false; }
        if (badMacros(raw)) { toast('Revisá los valores'); return false; }
        if (!isValidDateKey(d) || d > today()) { toast('Elegí una fecha válida (hoy o antes)'); return false; }
        const macros = normalizeMacros(raw);
        let foodId = food?.id || null;
        if (isNew && !food && el.querySelector('[data-f=savefood]')?.checked) {
          foodId = 'food-' + uid();
          await db.put('foods', { id: foodId, name, portion: '1 porción', kcal: macros.kcal, protein: macros.protein, fat: macros.fat, carbs: macros.carbs, order: foods.length, uses: 1, lastUsedAt: new Date().toISOString(), aliases: [] });
        } else if (isNew && food) {
          await db.put('foods', { ...food, uses: (food.uses || 0) + 1, lastUsedAt: new Date().toISOString() });
        }
        await saveMeal({
          ...m,
          name,
          kcal: macros.kcal, protein: macros.protein, fat: macros.fat, carbs: macros.carbs,
          qty: food ? qty : null,
          foodId,
          slot: el.querySelector('[data-f=slot]').value,
          date: d,
          time: el.querySelector('[data-f=time]').value || m.time,
        });
        changed = true;
        toast(isNew ? `Guardado: ${name}` : 'Comida actualizada');
      },
      onClose: () => resolve(changed),
    });
  });
}

// ---------- hoja: objetivos ----------
function targetsSheet(settings) {
  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: 'Objetivos diarios',
      doneText: 'Guardar',
      body: `
        <div class="group">
          ${numRow('Proteína', 'proteinTarget', 'g', settings.proteinTarget, 'sin objetivo')}
          ${numRow('Calorías', 'kcalTarget', 'kcal', settings.kcalTarget, 'sin objetivo')}
        </div>
        <p class="hint">Son una referencia para ver cuánto llevás en el día. Dejalos vacíos si no querés usarlos. En Progreso hay una estimación de tu mantenimiento según lo que comés y cómo cambia tu peso.</p>`,
      onMount: (el) => selectOnFocus(el),
      async onDone(el) {
        const p = parseNum(el.querySelector('[data-f=proteinTarget]').value);
        const k = parseNum(el.querySelector('[data-f=kcalTarget]').value);
        if ((p != null && (p <= 0 || p > 600)) || (k != null && (k <= 0 || k > 10000))) { toast('Revisá los valores'); return false; }
        await saveSettings({ proteinTarget: p, kcalTarget: k == null ? null : Math.round(k) });
        changed = true;
        toast('Objetivos guardados');
      },
      onClose: () => resolve(changed),
    });
  });
}

// ---------- frecuentes ----------
function foodSheet(food = null, count = 0) {
  const isNew = !food;
  const f = food || { name: '', portion: '1 porción', kcal: null, protein: null, fat: null, carbs: null };
  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: isNew ? 'Nueva frecuente' : 'Editar frecuente',
      doneText: 'Guardar',
      body: `
        <div class="group">
          <label class="row"><span class="row-label">Nombre</span><input class="row-input" data-f="name" type="text" value="${esc(f.name)}" placeholder="Ej: tostadas con queso"></label>
          <label class="row"><span class="row-label">Porción</span><input class="row-input" data-f="portion" type="text" value="${esc(f.portion || '')}" placeholder="Ej: 2 unidades"></label>
        </div>
        <div class="group-title">Valores por porción</div>
        <div class="group">
          ${numRow('Calorías', 'kcal', 'kcal', f.kcal, 'auto')}
          ${numRow('Proteína', 'protein', 'g', f.protein)}
          ${numRow('Carbohidratos', 'carbs', 'g', f.carbs)}
          ${numRow('Grasas', 'fat', 'g', f.fat)}
        </div>
        <p class="hint">Los valores de las frecuentes de ejemplo son aproximados: ajustalos a lo que comés vos (la etiqueta del paquete manda).</p>
        ${isNew ? '' : '<button class="btn destructive-text full" data-del>Borrar esta frecuente</button>'}`,
      onMount(el, close) {
        selectOnFocus(el);
        el.addEventListener('click', async (ev) => {
          if (!ev.target.closest('[data-del]')) return;
          const ok = await confirmDialog({ title: `¿Borrar "${f.name}"?`, message: 'Las comidas que ya registraste no cambian.', confirmText: 'Borrar', destructive: true });
          if (!ok) return;
          await db.del('foods', f.id);
          changed = true;
          toast('Frecuente borrada');
          close();
        });
        if (isNew) setTimeout(() => el.querySelector('[data-f=name]').focus(), 350);
      },
      async onDone(el) {
        const name = el.querySelector('[data-f=name]').value.trim();
        const raw = readMacros(el);
        if (!name) { toast('Poné un nombre'); return false; }
        if (raw.kcal == null && raw.protein == null && raw.fat == null && raw.carbs == null) { toast('Cargá al menos las calorías o un macro'); return false; }
        if (badMacros(raw)) { toast('Revisá los valores'); return false; }
        const { kcalEstimated, ...macros } = normalizeMacros(raw);
        await db.put('foods', {
          uses: 0, lastUsedAt: null, aliases: [], order: count,
          ...f,
          id: f.id || 'food-' + uid(),
          name,
          portion: el.querySelector('[data-f=portion]').value.trim(),
          ...macros,
        });
        changed = true;
        toast('Frecuente guardada');
      },
      onClose: () => resolve(changed),
    });
  });
}

export const foodsView = {
  async render(el) {
    const [all, settings] = await Promise.all([loadAll(), getSettings()]);
    const list = [...all.foods].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const hidden = settings.hiddenLearned || [];
    const learned = learnedFoods({ meals: all.meals, foods: all.foods, today: today(), hidden }).sort((a, b) => b.times - a.times);
    el.innerHTML = `
      <div class="page">
        <div class="nav"><a class="nav-back" href="#/comidas">${icons.back} Comidas</a></div>
        <header class="page-head tight"><h1 class="large-title">Frecuentes</h1></header>
        <button class="btn full tinted" data-action="new">${icons.plus} Nueva frecuente</button>
        ${learned.length ? `
          <div class="group-title">Sugeridas: las repetiste</div>
          <div class="group">${learned.map((f) => `
            <div class="row">
              <div class="row-main"><div class="row-label">${esc(f.name)}</div>
                <div class="sub nowrap">${f.times} días · ${esc(macroLine(f))}</div></div>
              <button class="link-btn small" data-action="keep" data-id="${esc(f.id)}">Guardar</button>
              <button class="link-btn small muted" data-action="hide" data-id="${esc(f.id)}">Ocultar</button>
            </div>`).join('')}</div>
          <p class="hint">Aparecen solas cuando cargás lo mismo en 2 días distintos (en los últimos 2 meses). También las ves en Comidas para sumarlas en un toque.</p>` : ''}
        ${list.length ? `<div class="group-title">Guardadas</div><div class="group">${list.map((f) => `
          <button class="row link" data-action="edit" data-id="${f.id}">
            <div class="row-main"><div class="row-label">${esc(f.name)}</div>
              ${f.portion ? `<div class="sub">${esc(f.portion)}</div>` : ''}
              <div class="sub nowrap">${esc(macroLine(f))}</div></div>
            <span class="row-value">${f.kcal != null ? n0(f.kcal) + ' kcal' : ''}</span>${icons.chevron}
          </button>`).join('')}</div>` : '<p class="hint center">No tenés frecuentes. Creá las comidas que repetís seguido para cargarlas en un toque.</p>'}
        <p class="hint">En Comidas aparecen primero las que comiste hace menos (también si las cargaste con palabras). Podés guardar como frecuente cualquier comida al cargarla.</p>
        ${hidden.length ? `<button class="link-btn center" data-action="unhide">Volver a mostrar las sugeridas ocultas (${hidden.length})</button>` : ''}
      </div>`;
    el.onclick = async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const rerender = () => foodsView.render(el);
      switch (b.dataset.action) {
        case 'new': if (await foodSheet(null, all.foods.length)) rerender(); return;
        case 'edit': {
          const f = all.foods.find((x) => x.id === b.dataset.id);
          if (f && (await foodSheet(f))) rerender();
          return;
        }
        case 'keep': {
          const l = learned.find((x) => x.id === b.dataset.id);
          if (!l) return;
          const f = await saveLearnedFood(l, all.foods.length);
          toast(`${f.name} guardada en frecuentes`);
          return rerender();
        }
        case 'hide': {
          const l = learned.find((x) => x.id === b.dataset.id);
          if (!l) return;
          await saveSettings({ hiddenLearned: [...hidden, l.key] });
          toast(`${l.name}: no se sugiere más`, { actionText: 'Deshacer', onAction: async () => { await saveSettings({ hiddenLearned: hidden }); rerender(); } });
          return rerender();
        }
        case 'unhide': await saveSettings({ hiddenLearned: [] }); return rerender();
      }
    };
  },
};
