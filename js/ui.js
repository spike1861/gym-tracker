// Componentes de interfaz estilo iOS: íconos, alertas, hojas inferiores, action sheets, toasts.
import { esc } from './util.js';

const svg = (body, { fill = false, w = 24 } = {}) =>
  `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  home: svg('<path d="M3.5 10.5 12 3.8l8.5 6.7V20a1 1 0 0 1-1 1H15v-6.2H9V21H4.5a1 1 0 0 1-1-1z"/>'),
  train: svg('<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>'),
  progress: svg('<path d="M4 19.5h16"/><path d="M5 15l4.5-4.5 3.5 3L19 7"/><path d="M15 7h4v4"/>'),
  history: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  settings: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', { w: 20 }),
  chevron: svg('<path d="M9 5l7 7-7 7"/>', { w: 16 }),
  back: svg('<path d="M15 4l-8 8 8 8"/>', { w: 22 }),
  more: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', { fill: true }),
  plus: svg('<path d="M12 5v14M5 12h14"/>', { w: 20 }),
  food: svg('<path d="M7 3v7.5M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 10.5V21"/><path d="M17.5 21V3c-2.3 1.3-3.8 4-3.8 7.5V14h3.8"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', { w: 24 }),
  sparkle: svg('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16v4M16.5 18h4"/>', { w: 20 }),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>', { w: 22 }),
  scale: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8.5 9.5a5 5 0 0 1 7 0l-2.5 2.5"/>', { w: 20 }),
};

const overlayRoot = () => document.body;

// ---------- toast ----------
let toastEl, toastTimer;
export function toast(message, { actionText, onAction, duration = 2600 } = {}) {
  toastEl?.remove();
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>${actionText ? `<button>${esc(actionText)}</button>` : ''}`;
  if (actionText) el.querySelector('button').onclick = () => { hide(); onAction?.(); };
  overlayRoot().appendChild(el);
  toastEl = el;
  requestAnimationFrame(() => el.classList.add('open'));
  const hide = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 250); };
  toastTimer = setTimeout(hide, actionText ? Math.max(duration, 6000) : duration);
}

// ---------- alerta / confirmación ----------
export function confirmDialog({ title, message = '', confirmText = 'Aceptar', cancelText = 'Cancelar', destructive = false }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'alert-backdrop';
    wrap.innerHTML = `
      <div class="alert" role="alertdialog" aria-modal="true">
        <div class="alert-body">
          <div class="alert-title">${esc(title)}</div>
          ${message ? `<div class="alert-msg">${esc(message)}</div>` : ''}
        </div>
        <div class="alert-buttons ${cancelText ? '' : 'single'}">
          ${cancelText ? `<button data-v="0">${esc(cancelText)}</button>` : ''}
          <button data-v="1" class="${destructive ? 'destructive' : 'bold'}">${esc(confirmText)}</button>
        </div>
      </div>`;
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) close(b.dataset.v === '1');
    });
    overlayRoot().appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    function close(v) {
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 200);
      resolve(v);
    }
  });
}

export const alertDialog = (title, message) => confirmDialog({ title, message, confirmText: 'OK', cancelText: '' });

// ---------- action sheet ----------
export function actionSheet({ title = '', message = '', actions }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'as-backdrop';
    wrap.innerHTML = `
      <div class="as">
        <div class="as-group">
          ${title || message ? `<div class="as-head">${title ? `<div class="as-title">${esc(title)}</div>` : ''}${message ? `<div class="as-msg">${esc(message)}</div>` : ''}</div>` : ''}
          ${actions.map((a, i) => `<button data-i="${i}" class="${a.destructive ? 'destructive' : ''}">${esc(a.text)}</button>`).join('')}
        </div>
        <button class="as-cancel" data-i="-1">Cancelar</button>
      </div>`;
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) close(Number(b.dataset.i));
      else if (e.target === wrap) close(-1);
    });
    overlayRoot().appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    function close(i) {
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 280);
      resolve(i >= 0 ? actions[i].value ?? actions[i].text : null);
    }
  });
}

// ---------- hoja inferior (sheet) ----------
/**
 * openSheet({ title, body, doneText, onDone(el) → false para no cerrar, onMount(el, close) })
 * Devuelve { el, close, closed: Promise }.
 */
export function openSheet({ title = '', body = '', doneText = '', cancelText = 'Cancelar', onDone, onMount, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-grabber"></div>
      <div class="sheet-head">
        <button class="sheet-btn" data-sheet="cancel">${esc(doneText ? cancelText : '')}</button>
        <div class="sheet-title">${esc(title)}</div>
        <button class="sheet-btn bold" data-sheet="done">${esc(doneText || 'Cerrar')}</button>
      </div>
      <div class="sheet-body">${body}</div>
    </div>`;
  let resolveClosed;
  const closed = new Promise((r) => (resolveClosed = r));
  let isClosed = false;
  const close = (value) => {
    if (isClosed) return;
    isClosed = true;
    document.activeElement?.blur?.();
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 320);
    onClose?.(value);
    resolveClosed(value);
  };
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap) return close(null);
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    if (b.dataset.sheet === 'cancel') return doneText ? close(null) : null;
    if (onDone && doneText) {
      const r = await onDone(wrap.querySelector('.sheet-body'));
      if (r === false) return;
      return close(r ?? true);
    }
    close(null);
  });
  overlayRoot().appendChild(wrap);
  const bodyEl = wrap.querySelector('.sheet-body');
  onMount?.(bodyEl, close);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return { el: bodyEl, close, closed };
}

/** Selecciona el contenido de un input al tocarlo (más rápido para reemplazar un número). */
export function selectOnFocus(root) {
  root.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t.matches?.('input.num, input[data-select]')) setTimeout(() => { try { t.setSelectionRange(0, t.value.length); } catch { /* */ } }, 0);
  });
}

/** Muestra el valor de cada <select class="row-input"> como texto (el select queda invisible encima). */
export function initSelectEnhancer() {
  const enhance = (root) => {
    for (const sel of root.querySelectorAll?.('select.row-input') || []) {
      let v = sel.previousElementSibling;
      if (!v || !v.classList.contains('sel-value')) {
        v = document.createElement('span');
        v.className = 'sel-value';
        sel.before(v);
      }
      v.textContent = sel.selectedOptions[0]?.textContent ?? '';
    }
  };
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && enhance(n)))).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('change', (e) => e.target.matches?.('select.row-input') && enhance(e.target.parentElement));
  enhance(document.body);
}
