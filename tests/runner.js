// Runner de tests mínimo para el navegador (sin Node).
const tests = [];
let currentFile = '';

export function describe(name, fn) {
  currentFile = name;
  fn();
}
export function test(name, fn) {
  tests.push({ group: currentFile, name, fn });
}

const fmt = (v) => (typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) ?? String(v));
export const assert = {
  ok(v, msg = 'esperaba verdadero') { if (!v) throw new Error(msg); },
  equal(a, b, msg = '') { if (a !== b) throw new Error(`${msg ? msg + ': ' : ''}esperaba ${fmt(b)}, obtuve ${fmt(a)}`); },
  deepEqual(a, b, msg = '') { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg ? msg + ': ' : ''}esperaba ${fmt(b)}, obtuve ${fmt(a)}`); },
  close(a, b, tol = 1e-6, msg = '') { if (!(Math.abs(a - b) <= tol)) throw new Error(`${msg ? msg + ': ' : ''}esperaba ≈${b} (±${tol}), obtuve ${a}`); },
  throws(fn, msg = 'esperaba que lance un error') { try { fn(); } catch { return; } throw new Error(msg); },
};

export async function run(out) {
  let passed = 0;
  const failures = [];
  let html = '';
  let group = null;
  for (const t of tests) {
    if (t.group !== group) { group = t.group; html += `<h2>${group}</h2>`; }
    try {
      await t.fn();
      passed++;
      html += `<div class="t pass">✓ ${t.name}</div>`;
    } catch (e) {
      failures.push({ group: t.group, name: t.name, error: String(e?.message || e) });
      html += `<div class="t fail">✗ ${t.name}<pre>${String(e?.stack || e).replace(/</g, '&lt;')}</pre></div>`;
    }
  }
  const summary = `<div class="summary ${failures.length ? 'fail' : 'pass'}">${passed} OK · ${failures.length} fallaron</div>`;
  out.innerHTML = summary + html;
  window.__testResults = { passed, failed: failures.length, failures };
  document.title = failures.length ? `FAIL ${failures.length}/${tests.length}` : `PASS ${passed}/${tests.length}`;
}
