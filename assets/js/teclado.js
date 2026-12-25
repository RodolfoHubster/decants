/**
 * teclado.js — Que el teclado del celular no regrese solo después de buscar.
 *
 * Al bajar el teclado con "atrás", Android lo esconde pero la caja de búsqueda
 * se queda seleccionada. Con el siguiente toque —un perfume, un tamaño— volvía
 * a salir y la página brincaba de regreso hasta la búsqueda. Aquí la caja se
 * suelta en cuanto terminas de escribir: al bajar el teclado, al deslizar los
 * resultados, al tocar otra cosa o con "Buscar" del teclado.
 */

/** Menos que esto es la barra de direcciones que aparece y desaparece. */
export const ALTO_MINIMO = 120;

/**
 * Sabe si el teclado está abierto por cuánto se achicó lo que se ve.
 * `medir(ancho, alto)` → { abierto, cerro }; `cerro` es true una sola vez,
 * cuando se acaba de esconder. Girar el teléfono empieza de nuevo.
 */
export function crearVigia() {
  let ancho = 0, completo = 0, abierto = false;
  return {
    get abierto() { return abierto; },
    medir(w, h) {
      if (Math.abs(w - ancho) > 1) { ancho = w; completo = 0; abierto = false; }
      completo = Math.max(completo, h);
      const ahora = completo - h > ALTO_MINIMO;
      const cerro = abierto && !ahora;
      abierto = ahora;
      return { abierto, cerro };
    },
  };
}

/**
 * Cuida las cajas de búsqueda que cumplan `selector` (también las que se
 * creen después).
 */
export function cuidarTeclado(selector) {
  const enfocada = () => {
    const a = document.activeElement;
    return a && a.matches && a.matches(selector) ? a : null;
  };
  const soltar = () => { const a = enfocada(); if (a) a.blur(); };
  const vigia = crearVigia();
  const vv = window.visualViewport;
  // Con zoom de dedos lo visible también se achica: por eso se multiplica.
  const medir = () => vigia.medir(Math.round(vv.width * vv.scale), Math.round(vv.height * vv.scale));

  if (vv) {
    medir();
    vv.addEventListener('resize', () => { if (medir().cerro) soltar(); });
  }

  const fuera = t => { const a = enfocada(); return !!a && t instanceof Node && !a.contains(t); };

  let y0 = null;
  document.addEventListener('touchstart', e => {
    y0 = e.touches[0] ? e.touches[0].clientY : null;
    // Ya sin teclado: se suelta ANTES del toque, para que no lo vuelva a abrir.
    if (!vigia.abierto && fuera(e.target)) soltar();
  }, { passive: true, capture: true });
  document.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (t && y0 != null && Math.abs(t.clientY - y0) > 10 && fuera(e.target)) soltar();
  }, { passive: true, capture: true });
  // Tocar otra cosa con el teclado abierto: hasta el final del toque, para que
  // la pantalla no cambie de tamaño a medio toque.
  document.addEventListener('click', e => {
    if (e.pointerType !== 'mouse' && fuera(e.target)) soltar();
  }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && 'ontouchstart' in window && e.target === enfocada()) soltar();
  });
}
