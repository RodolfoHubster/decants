/**
 * hoja.js — Las ventanitas del panel (DOM). En el teléfono suben desde abajo;
 * en la computadora salen al centro. Un solo diseño para todas.
 *
 * Siempre quedan ENCIMA de la canasta: antes las de la canasta se abrían en la
 * capa 1060 y la canasta estaba en la 9010, así que quedaban atrás (capas en
 * canasta.css).
 *
 *   const h = abrirHoja({ titulo, sub, html, alMontar(el, h) });  h.cerrar();
 *   const r = await preguntar({ titulo, texto, opciones: [{ id, texto, sub, icono, tono }] });
 *
 * Se cierran con la X, tocando afuera, con Escape y, desde la canasta, con "atrás" del
 * teléfono (canasta-panel.js).
 */
const pila = [];
const escapar = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { escapar };

/** Con el teclado abierto, la hoja ocupa solo lo que se ve (si no, quedaba tapada). */
function ajustarAlto() {
  const vv = window.visualViewport;
  if (!vv) return;
  pila.forEach(h => { h.capa.style.height = `${vv.height}px`; h.capa.style.top = `${vv.offsetTop}px`; });
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', ajustarAlto);
  window.visualViewport.addEventListener('scroll', ajustarAlto);
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !pila.length) return;
  e.preventDefault(); e.stopPropagation();
  pila[pila.length - 1].cerrar();
}, true);

/** ¿Hay una hoja abierta? Cierra la de arriba (lo usa "atrás" en la canasta). */
export function cerrarDeArriba() {
  if (!pila.length) return false;
  pila[pila.length - 1].cerrar();
  return true;
}

export function abrirHoja({ titulo = '', sub = '', html = '', clase = '', alMontar = null, alCerrar = null } = {}) {
  const antes = document.activeElement;
  const capa = document.createElement('div');
  capa.className = `hoja-capa ${clase}`;
  capa.innerHTML = `
    <div class="hoja" role="dialog" aria-modal="true" aria-label="${escapar(titulo)}" tabindex="-1">
      <div class="hoja-asa" aria-hidden="true"></div>
      <header class="hoja-cab"><div><h3>${escapar(titulo)}</h3>${sub ? `<p>${escapar(sub)}</p>` : ''}</div>
        <button type="button" class="hoja-x" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button></header>
      <div class="hoja-cuerpo">${html}</div>
    </div>`;
  let cerrada = false;
  const h = {
    capa,
    el: capa.querySelector('.hoja-cuerpo'),
    titulo: t => { capa.querySelector('.hoja-cab h3').textContent = t; },
    cerrar(resultado) {
      if (cerrada) return;
      cerrada = true;
      pila.splice(pila.indexOf(h), 1);
      capa.classList.remove('abierta');
      setTimeout(() => capa.remove(), 200);
      if (antes && antes.isConnected && typeof antes.focus === 'function' && !('ontouchstart' in window)) antes.focus({ preventScroll: true });
      if (alCerrar) alCerrar(resultado);
    },
  };
  capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('.hoja-x')) h.cerrar(); });
  // Deslizar la lista esconde el teclado, para ver los resultados completos.
  capa.addEventListener('touchmove', e => {
    const a = document.activeElement;
    if (a && a.matches('input') && capa.contains(a) && !a.contains(e.target) && e.target.closest('.hoja-lista')) a.blur();
  }, { passive: true });
  document.body.appendChild(capa);
  pila.push(h);
  ajustarAlto();
  void capa.offsetWidth;
  capa.classList.add('abierta');
  capa.querySelector('.hoja').focus({ preventScroll: true });
  if (alMontar) alMontar(h.el, h);
  return h;
}

/**
 * Una pregunta con botones grandes. Devuelve el `id` de lo que tocaste, o null
 * si la cerraste.
 */
export function preguntar({ titulo, texto = '', opciones = [], clase = '' }) {
  return new Promise(ok => {
    abrirHoja({
      titulo, clase: `hoja-pregunta ${clase}`,
      html: `${texto ? `<p class="hoja-texto">${texto}</p>` : ''}<div class="hoja-ops">${opciones.map(o => `
        <button type="button" class="hoja-op ${o.tono || ''}" data-id="${escapar(o.id)}">
          ${o.icono ? `<i class="bi ${o.icono}"></i>` : ''}<span><b>${escapar(o.texto)}</b>${o.sub ? `<small>${escapar(o.sub)}</small>` : ''}</span>
        </button>`).join('')}</div>`,
      alMontar: (el, h) => el.addEventListener('click', e => {
        const b = e.target.closest('[data-id]');
        if (b) h.cerrar(b.dataset.id);
      }),
      alCerrar: r => ok(r ?? null),
    });
  });
}
