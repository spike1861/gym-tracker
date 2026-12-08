// Temporizador de descanso. Basado en la hora de fin (sobrevive a cerrar/abrir la app).
const KEY = 'restTimer';
let state = load();
let el, tick, audioCtx, parts;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}
function save() {
  if (state) localStorage.setItem(KEY, JSON.stringify(state));
  else localStorage.removeItem(KEY);
}

export function initTimer(container) {
  el = container;
  el.innerHTML = `
    <div class="rest-bar"><div class="rest-fill"></div></div>
    <span class="rest-label">Descanso</span>
    <span class="rest-time">0:00</span>
    <button class="rest-btn" data-t="-15" aria-label="Restar 15 segundos">−15</button>
    <button class="rest-btn" data-t="15" aria-label="Sumar 15 segundos">+15</button>
    <button class="rest-btn close" data-t="x" aria-label="Cerrar">✕</button>`;
  parts = { fill: el.querySelector('.rest-fill'), time: el.querySelector('.rest-time'), label: el.querySelector('.rest-label') };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'x') return stopRest();
    if (!state) return;
    const d = Number(b.dataset.t) * 1000;
    state.endAt = Math.max(Date.now() + 1000, state.endAt + d);
    state.total = Math.max(1000, state.total + d);
    save();
    render();
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && state && render());
  if (state && state.endAt > Date.now()) loop();
  else { state = null; save(); hide(); }
}

/** Llamar desde un toque del usuario para que iOS deje sonar el aviso después. */
export function unlockAudio() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* sin audio */ }
}

export function startRest(seconds) {
  if (!el || !(seconds > 0)) return;
  state = { endAt: Date.now() + seconds * 1000, total: seconds * 1000 };
  save();
  loop();
}

export function stopRest() {
  state = null;
  save();
  clearInterval(tick);
  hide();
}

function loop() {
  clearInterval(tick);
  el.hidden = false;
  el.classList.remove('finished');
  document.getElementById('app')?.classList.add('has-timer');
  render();
  tick = setInterval(render, 250);
}

function render() {
  if (!state) return;
  const leftMs = state.endAt - Date.now();
  if (leftMs <= 0) return finish(-leftMs);
  const left = Math.ceil(leftMs / 1000);
  parts.time.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  parts.label.textContent = 'Descanso';
  parts.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, leftMs / state.total))})`;
}

function finish(lateMs) {
  clearInterval(tick);
  state = null;
  save();
  if (lateMs > 15000) return hide(); // terminó hace rato (app en segundo plano): no molestar
  beep();
  el.classList.add('finished');
  parts.time.textContent = '0:00';
  parts.label.textContent = 'Listo, a la próxima serie';
  parts.fill.style.transform = 'scaleX(0)';
  setTimeout(() => { if (!state) hide(); }, 4000);
}

function hide() {
  if (!el) return;
  el.hidden = true;
  el.classList.remove('finished');
  document.getElementById('app')?.classList.remove('has-timer');
}

function beep() {
  try {
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([200, 100, 200]);
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    [0, 0.22].forEach((dt) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.2);
    });
  } catch { /* sin audio */ }
}
