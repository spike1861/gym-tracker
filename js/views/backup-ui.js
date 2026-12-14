// Flujos de interfaz de backup: exportar (en dos toques por iOS), CSV, importar, copias automáticas.
import * as db from '../db.js';
import { prepareBackupFile, prepareCSVFiles, shareFiles, markBackupDone, readBackupFile, importBackup } from '../backup.js';
import { esc, fmtSize, fmtNum, formatDate } from '../util.js';
import { openSheet, actionSheet, confirmDialog, alertDialog, toast } from '../ui.js';

const countsText = (c = {}) =>
  [
    [c.sessions, 'entrenamiento', 'entrenamientos'],
    [c.sets, 'serie', 'series'],
    [c.bodyweight, 'pesaje', 'pesajes'],
    [c.meals, 'comida', 'comidas'],
    [c.inputs, 'texto', 'textos'],
  ]
    .filter(([n]) => n)
    .map(([n, one, many]) => `${fmtNum(n, 0)} ${n === 1 ? one : many}`)
    .join(' · ') || 'Sin registros todavía';

const countsOf = (stores) => Object.fromEntries(Object.entries(stores || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));

/** Prepara el archivo y muestra un botón para compartir (iOS exige un toque directo). */
function shareSheet({ title, files, summary, onShared }) {
  return new Promise((resolve) => {
    let done = false;
    const size = files.reduce((a, f) => a + f.size, 0);
    openSheet({
      title,
      body: `
        <div class="share-card">
          <div class="share-files">${files.map((f) => `<div class="share-file">${esc(f.name)}</div>`).join('')}</div>
          <div class="sub">${esc(summary)} · ${fmtSize(size)}</div>
        </div>
        <button class="btn primary big full" data-share>Guardar o compartir</button>
        <p class="hint">En la hoja de compartir elegí <b>Guardar en Archivos</b> y una carpeta de <b>iCloud Drive</b>.</p>`,
      onMount(el, close) {
        el.querySelector('[data-share]').onclick = async () => {
          const r = await shareFiles(files, title);
          if (r === 'cancelled') return;
          done = true;
          await onShared?.(r);
          close();
        };
      },
      onClose: () => resolve(done),
    });
  });
}

export async function exportBackupFlow() {
  const { file, data } = await prepareBackupFile();
  return shareSheet({
    title: 'Backup completo',
    files: [file],
    summary: countsText(countsOf(data.stores)),
    onShared: async () => {
      await markBackupDone();
      toast('Backup listo');
    },
  });
}

export async function exportCSVFlow() {
  const files = await prepareCSVFiles();
  return shareSheet({ title: 'Exportar CSV', files, summary: files.length > 2 ? 'Series, peso corporal y comidas' : 'Series y peso corporal', onShared: () => toast('CSV exportado') });
}

/** Abre el selector de archivos e importa. Resuelve true si importó algo. */
export function importFlow() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(false);
      resolve(await importFromFile(file));
    };
    input.click();
  });
}

async function importFromFile(file) {
  const res = await readBackupFile(file);
  if (!res.ok) {
    await alertDialog('No se puede importar', res.errors.join('\n'));
    return false;
  }
  return importChosen(res.data, `Backup del ${res.exportedAt ? formatDate(res.exportedAt.slice(0, 10), { year: true }) : '?'}`, countsText(res.counts));
}

async function importChosen(data, title, summary) {
  const mode = await actionSheet({
    title,
    message: summary,
    actions: [
      { text: 'Combinar con mis datos', value: 'merge' },
      { text: 'Reemplazar todo', value: 'replace', destructive: true },
    ],
  });
  if (!mode) return false;
  if (mode === 'replace') {
    const ok = await confirmDialog({
      title: '¿Reemplazar todos tus datos?',
      message: 'Lo que tenés ahora en el teléfono se reemplaza por el backup. Antes se guarda una copia automática por si acaso.',
      confirmText: 'Reemplazar',
      destructive: true,
    });
    if (!ok) return false;
  }
  try {
    const r = await importBackup(data, mode);
    toast(mode === 'replace' ? 'Datos reemplazados' : `Listo: ${fmtNum(r.written, 0)} registros nuevos o actualizados`);
    return true;
  } catch (err) {
    console.error(err);
    await alertDialog('Falló la importación', 'No se cambió nada. ' + (err?.message || ''));
    return false;
  }
}

/** Lista de copias automáticas (antes de migrar o importar): exportar o restaurar. */
export async function snapshotsFlow() {
  const snaps = await db.listSnapshots();
  return new Promise((resolve) => {
    let changed = false;
    openSheet({
      title: 'Copias automáticas',
      body: `
        <p class="hint">Se guardan solas antes de actualizar la estructura de datos o de importar un backup. Se conservan las últimas 5.</p>
        ${snaps.length ? `<div class="group">${snaps.map((s) => `
          <button class="row link" data-id="${s.id}">
            <div class="row-main"><div class="row-label">${esc(s.reason)}</div><div class="sub">${formatDate(s.createdAt.slice(0, 10), { year: true })} ${s.createdAt.slice(11, 16)} UTC · ${countsText(countsOf(s.data?.stores))}</div></div>
          </button>`).join('')}</div>` : '<p class="hint center">Todavía no hay copias automáticas.</p>'}`,
      onMount(el, close) {
        el.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-id]');
          if (!b) return;
          const snap = snaps.find((s) => s.id === b.dataset.id);
          const act = await actionSheet({ title: snap.reason, actions: [{ text: 'Exportar esta copia', value: 'export' }, { text: 'Restaurar esta copia', value: 'restore', destructive: true }] });
          if (act === 'export') {
            const { file } = await prepareBackupFile(snap.data);
            await shareSheet({ title: 'Copia automática', files: [file], summary: countsText(countsOf(snap.data.stores)) });
          } else if (act === 'restore') {
            const ok = await confirmDialog({ title: '¿Restaurar esta copia?', message: 'Tus datos actuales se reemplazan por esta copia (antes se guarda otra copia automática de lo actual).', confirmText: 'Restaurar', destructive: true });
            if (!ok) return;
            await importBackup(snap.data, 'replace');
            changed = true;
            toast('Copia restaurada');
            close();
          }
        });
      },
      onClose: () => resolve(changed),
    });
  });
}
