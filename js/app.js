// Arranque: base de datos, router, tab bar, temporizador y service worker.
import { openDB, requestPersist } from './db.js';
import { getActiveSession } from './data.js';
import { currentPath } from './router.js';
import { icons, toast, initSelectEnhancer } from './ui.js';
import { initTimer } from './timer.js';
import * as home from './views/home.js';
import * as workout from './views/workout.js';
import * as history from './views/history.js';
import * as settings from './views/settings.js';
import * as progress from './views/progress.js';
import * as meals from './views/meals.js';
import * as aiViews from './views/ai.js';
import { disposeCharts } from './charts.js';

const TABS = [
  { id: 'home', href: '#/', label: 'Inicio', icon: icons.home },
  { id: 'train', href: '#/entrenar', label: 'Entrenar', icon: icons.train },
  { id: 'meals', href: '#/comidas', label: 'Comidas', icon: icons.food },
  { id: 'progress', href: '#/progreso', label: 'Progreso', icon: icons.progress },
  { id: 'history', href: '#/historial', label: 'Historial', icon: icons.history },
];

const ROUTES = [
  { re: /^\/$/, view: home, tab: 'home' },
  { re: /^\/entrenar$/, view: workout, tab: 'train' },
  { re: /^\/sesion\/([\w-]+)$/, view: workout, tab: 'history', params: (m) => ({ id: m[1] }) },
  { re: /^\/comidas$/, view: meals.main, tab: 'meals' },
  { re: /^\/comidas\/frecuentes$/, view: meals.foodsView, tab: 'meals' },
  { re: /^\/comidas\/(\d{4}-\d{2}-\d{2})$/, view: meals.main, tab: 'meals', params: (m) => ({ date: m[1] }) },
  { re: /^\/progreso$/, view: progress.overview, tab: 'progress' },
  { re: /^\/progreso\/ejercicio\/([\w-]+)$/, view: progress.exercise, tab: 'progress', params: (m) => ({ id: m[1] }) },
  { re: /^\/historial(?:\/(peso))?$/, view: history, tab: 'history', params: (m) => ({ tab: m[1] }) },
  { re: /^\/ia\/([\w-]+)$/, view: aiViews.review, tab: 'home', params: (m) => ({ id: m[1] }) },
  { re: /^\/textos$/, view: aiViews.list, tab: 'home' },
  { re: /^\/ajustes$/, view: settings.main, tab: 'home' },
  { re: /^\/ajustes\/plantillas$/, view: settings.templates, tab: 'home' },
  { re: /^\/ajustes\/plantilla\/([\w-]+)$/, view: settings.templateEdit, tab: 'home', params: (m) => ({ id: m[1] }) },
  { re: /^\/ajustes\/ejercicios$/, view: settings.exercises, tab: 'home' },
];

const viewEl = document.getElementById('view');
const tabbar = document.querySelector('.tabbar');
let currentView = null;
let lastPath = null;

function renderTabbar() {
  tabbar.innerHTML = TABS.map((t) => `<a href="${t.href}" data-tab="${t.id}">${t.icon}<span>${t.label}</span><i class="tab-dot"></i></a>`).join('');
}

async function updateBadges() {
  const active = await getActiveSession().catch(() => null);
  tabbar.querySelector('[data-tab=train]')?.classList.toggle('has-dot', !!active);
}

async function route() {
  const path = currentPath();
  let match = null;
  let r = ROUTES.find((x) => (match = path.match(x.re)));
  if (!r) {
    location.replace('#/');
    return;
  }
  currentView?.destroy?.();
  disposeCharts();
  currentView = r.view;
  for (const a of tabbar.querySelectorAll('a')) a.classList.toggle('active', a.dataset.tab === r.tab);
  // Cada render escribe en un contenedor nuevo: si el usuario navega rápido, los renders viejos no pisan nada.
  const container = document.createElement('div');
  container.className = 'view-inner';
  viewEl.replaceChildren(container);
  if (path !== lastPath) viewEl.scrollTop = 0;
  lastPath = path;
  try {
    await r.view.render(container, r.params ? r.params(match) : {});
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="page"><p class="hint center">Algo falló al mostrar esta pantalla.<br><small>${String(err?.message || err)}</small></p></div>`;
  }
  updateBadges();
}

// Volver a tocar la pestaña activa → scroll arriba.
tabbar.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && a.classList.contains('active') && a.getAttribute('href') === '#' + currentPath()) {
    e.preventDefault();
    viewEl.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

function registerSW() {
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  if (isLocal && !location.search.includes('sw=1')) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (worker) =>
      toast('Hay una versión nueva de la app', { actionText: 'Actualizar', onAction: () => worker.postMessage('skipWaiting') });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) offer(nw);
      });
    });
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
  });
}

async function boot() {
  renderTabbar();
  initSelectEnhancer();
  initTimer(document.getElementById('rest-timer'));
  try {
    await openDB();
  } catch (err) {
    viewEl.innerHTML = `<div class="page"><p class="hint center">No se pudo abrir la base de datos del teléfono.<br><small>${String(err?.message || err)}</small></p></div>`;
    return;
  }
  requestPersist();
  window.addEventListener('hashchange', route);
  await route();
  registerSW();
}

boot();
