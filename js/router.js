// Navegación por hash (#/ruta). Funciona igual en GitHub Pages y offline.
export function go(path) {
  const target = '#' + path;
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

export const currentPath = () => location.hash.replace(/^#/, '') || '/';
