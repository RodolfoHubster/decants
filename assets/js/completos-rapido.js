/**
 * completos-rapido.js — "Todos mis perfumes" de Botellas completas (DOM).
 *
 * Todos tus decants en una lista con su interruptor: lo prendes y ya sale en la
 * tienda como botella completa, con la misma foto y descripción. El tamaño se
 * toma de tu botella y el precio es opcional: sin él, el cliente pregunta por
 * WhatsApp. Se guarda en el propio decant (`perfumes/{id}.completo`, reglas en
 * completo-decant.js). El que ya tiene ficha propia prende o apaga su ficha.
 */
import { db, doc, updateDoc, writeBatch } from './firebase-config.js';
import { toast } from './toast.js';
import { imgThumb, imgOPlaceholder } from './cloudinary.js';
import { matchSearch, puntajeBusqueda } from './search-engine.js?v=3';
import { completoNuevo, completoVisible, esSuFicha, tamanosDe, tamanoBotella } from './completo-decant.js?v=2';
import { preguntar, abrirHoja, escapar as esc } from './hoja.js';

const pesos = n => '$' + Number(n).toLocaleString('es-MX');
export const ESTADOS = [['preguntar', 'Que pregunten'], ['en-stock', 'En stock'], ['bajo-pedido', 'Bajo pedido']];
const NOMBRE = { preguntar: 'Que pregunten', 'en-stock': 'En stock', 'bajo-pedido': 'Bajo pedido', agotado: 'Agotado' };
const MEDIDAS = [30, 50, 75, 100, 125, 200];
// Una que estaba apagada (o agotada) vuelve como "Pregunta disponibilidad": su
// "En stock" era de cuando la apagaste.
const REVIVE = { activo: true, disponibilidad: 'preguntar' };

/**
 * @param {object} op
 *   cont      dónde se pinta;  cargar() → Promise de los decants;
 *   fichas()  las de `perfumes_completos`;  buscar() → lo escrito en la búsqueda;
 *   guardarFicha(id, cambios) → Promise;  editarFicha(id)
 */
export function iniciarRapido({ cont, cargar, fichas, buscar, guardarFicha, editarFicha }) {
  let decants = null;
  let filtro = 'todos';
  let abierto = null;      // el que estás editando
  let arriba = null;       // su ventanita abre hacia arriba (se decide al abrirla)
  let anterior = null;     // para "Deshacer" lo de "marcar todos"

  const fichaDe = d => fichas().find(f => esSuFicha(f, d)) || null;
  const prendido = d => { const f = fichaDe(d); return f ? completoVisible(f) : !!d.completo?.activo; };
  const datos = d => fichaDe(d) || d.completo || {};

  function visibles() {
    const q = buscar().trim();
    let l = decants.filter(d => !q || matchSearch(q, `${d.nombre} ${d.marca || ''}`));
    if (filtro === 'si') l = l.filter(prendido);
    if (filtro === 'no') l = l.filter(d => !prendido(d));
    if (q) {
      const pts = new Map(l.map(d => [d, puntajeBusqueda(q, [d.nombre, `${d.marca || ''} ${d.nombre}`])]));
      l = [...l].sort((a, b) => pts.get(b) - pts.get(a));
    }
    return l;
  }

  function resumen(d) {
    const c = datos(d);
    const t = tamanosDe(c).map(x => `${x.ml} ml${x.precio ? ` ${pesos(x.precio)}` : ''}`).join(', ');
    return [t, NOMBRE[c.disponibilidad] || NOMBRE.preguntar].filter(Boolean).join(' · ');
  }

  function detalle(d) {
    const c = d.completo || {};
    const t = tamanosDe(c);
    const mls = [...new Set([...MEDIDAS, tamanoBotella(d), ...t.map(x => x.ml)])].sort((a, b) => a - b);
    return `<div class="cr-det">
      <p>Tamaño</p>
      <div class="cn-chips">${mls.map(ml => `<button type="button" data-cr="tamano" data-valor="${ml}" class="${t.some(x => x.ml === ml) ? 'on' : ''}" aria-pressed="${t.some(x => x.ml === ml)}">${ml} ml</button>`).join('')}
        <button type="button" data-cr="otro">Otro…</button></div>
      <p>Precio <small>opcional: vacío, te preguntan por WhatsApp</small></p>
      <div class="cr-precios">${t.map(x => `<label><b>${x.ml} ml</b><span class="cn-pesos"><i>$</i><input type="number" min="0" inputmode="numeric" data-cr-precio="${x.ml}" value="${x.precio ?? ''}" placeholder="Sin precio" aria-label="Precio de ${x.ml} ml"></span></label>`).join('')}</div>
      <p>¿La tienes?</p>
      <div class="cn-seg">${ESTADOS.map(([v, n]) => `<button type="button" data-cr="estado" data-valor="${v}" class="${(c.disponibilidad || 'preguntar') === v ? 'on' : ''}">${n}</button>`).join('')}</div>
    </div>`;
  }

  function fila(d) {
    const si = prendido(d), f = fichaDe(d), edita = si && abierto === d.id && !f;
    return `<div class="cr-fila${si ? ' on' : ''}${edita ? ` abierta${arriba ? ' arriba' : ''}` : ''}" data-id="${esc(d.id)}">
      <img src="${esc(imgOPlaceholder(d.imagen, imgThumb))}" alt="" loading="lazy" width="44" height="44">
      <span class="cn-txt"><b>${esc(d.nombre)}</b><small>${si ? esc(resumen(d)) : `${esc(d.marca || '')}${d.estadoStock === 'agotado' ? ' · decant agotado' : ''}`}</small></span>
      ${si ? `<button type="button" class="cn-ico" data-cr="${f ? 'ficha' : 'editar'}" aria-label="Tamaño y precio de ${esc(d.nombre)}" title="Tamaño y precio"><i class="bi bi-${edita ? 'chevron-up' : 'sliders'}"></i></button>` : ''}
      <button type="button" class="cr-sw" data-cr="prender" role="switch" aria-checked="${si}" aria-label="${esc(d.nombre)} en botella completa"></button>
      ${edita ? detalle(d) : ''}
    </div>`;
  }

  function pintar() {
    if (!decants) return;
    const l = visibles();
    const si = decants.filter(prendido).length;
    const chip = (id, texto, n) => `<button type="button" data-cr="filtro" data-valor="${id}" class="${filtro === id ? 'on' : ''}">${texto} <small>${n}</small></button>`;
    const porMarcar = l.filter(d => !prendido(d)).length, marcados = l.length - porMarcar;
    cont.innerHTML = `
      <p class="pc-intro"><i class="bi bi-hand-index-thumb"></i> Prende los que vendes en botella completa. Salen en la tienda con la misma foto y descripción del decant; el precio es opcional.</p>
      <div class="cr-barra"><div class="cn-chips">${chip('todos', 'Todos', decants.length)}${chip('si', 'En la tienda', si)}${chip('no', 'Sin marcar', decants.length - si)}</div>
        ${porMarcar && filtro !== 'si' ? `<button type="button" class="btn btn-outline btn-sm" data-cr="todos-si"><i class="bi bi-check2-all"></i> Prender ${porMarcar === 1 ? 'el que falta' : `los ${porMarcar}`}</button>`
    : marcados && filtro === 'si' ? `<button type="button" class="btn btn-outline btn-sm" data-cr="todos-no">Apagar ${marcados === 1 ? 'este' : `los ${marcados}`}</button>` : ''}</div>
      ${anterior ? `<div class="cn-aviso cr-aviso"><span>${anterior.texto}</span><button type="button" data-cr="deshacer">Deshacer</button></div>` : ''}
      <div class="cr-lista">${l.map(fila).join('') || '<p class="cn-vacio">Ninguno con esa búsqueda.</p>'}</div>`;
    acomodar();
  }

  /** Tamaño y precio flotan sobre la lista: si abajo no caben, abren hacia arriba. */
  function acomodar() {
    const f = cont.querySelector('.cr-fila.abierta');
    if (!f) { arriba = null; return; }
    if (arriba !== null) return;             // ya abierta: no brinca de lado mientras la usas
    const det = f.querySelector('.cr-det');
    const alto = det.offsetHeight, r = f.getBoundingClientRect();
    const techo = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
    arriba = r.bottom + alto > window.innerHeight - 8 && r.top - alto > techo + 8;
    f.classList.toggle('arriba', arriba);
    if (!arriba) det.scrollIntoView({ block: 'nearest' });
  }

  function cerrar() {
    abierto = null;
    pintar();
  }

  /** Cambia el decant en pantalla y en Firestore; si falla, lo regresa. */
  async function guardar(d, cambios) {
    const antes = d.completo ? structuredClone(d.completo) : undefined;
    if (!d.completo) {
      d.completo = { ...completoNuevo(d), ...cambios };
    } else {
      Object.entries(cambios).forEach(([k, v]) => {
        const [a, b] = k.split('.');
        if (b) d.completo[a] = { ...(d.completo[a] || {}), [b]: v }; else d.completo[a] = v;
      });
    }
    try {
      await updateDoc(doc(db, 'perfumes', d.id), antes
        ? Object.fromEntries(Object.entries(cambios).map(([k, v]) => [`completo.${k}`, v]))
        : { completo: d.completo });
      return true;
    } catch (e) {
      if (antes) d.completo = antes; else delete d.completo;
      pintar();
      toast('No se pudo guardar: ' + e.message, 'error');
      return false;
    }
  }

  async function prender(d) {
    const f = fichaDe(d), va = !prendido(d);
    abierto = null; anterior = null;
    if (f) {
      await guardarFicha(f.id, va ? REVIVE : { activo: false });
      pintar();
      return;
    }
    const espera = guardar(d, va ? REVIVE : { activo: false });
    pintar();   // al instante; si falla, `guardar` lo regresa
    await espera;
  }

  /** Prende o apaga todos los de la lista de un jalón (con deshacer). */
  async function todos(va, deshacer = null) {
    const l = deshacer ? deshacer.l : visibles().filter(d => prendido(d) !== va);
    if (!l.length) return;
    const conFicha = l.filter(fichaDe), sueltos = l.filter(d => !fichaDe(d));
    const previas = conFicha.map(fichaDe).map(f => ({ id: f.id, activo: f.activo !== false, disponibilidad: f.disponibilidad || 'en-stock' }));
    // Cómo queda cada decant: al deshacer, exactamente como estaba.
    const estaban = new Map(sueltos.map(d => [d.id, d.completo ? { activo: !!d.completo.activo, disponibilidad: d.completo.disponibilidad || 'preguntar' } : { activo: false, disponibilidad: 'preguntar' }]));
    const queda = d => (deshacer ? deshacer.estaban.get(d.id) : va ? REVIVE : { activo: false });
    if (!deshacer) {
      const r = await preguntar({
        titulo: va ? `¿Prender ${l.length} perfumes?` : `¿Apagar ${l.length} perfumes?`,
        texto: va ? 'Van a salir en “Perfumes completos” de tu tienda con “Pregunta disponibilidad”. Luego puedes ponerle precio a los que quieras.' + (conFicha.length ? ` <b>${conFicha.length}</b> ya ${conFicha.length === 1 ? 'tiene ficha y sale con el precio que tenía' : 'tienen ficha y salen con el precio que tenían'}: revísalo en “Con ficha”.` : '') : 'Dejan de salir en “Perfumes completos”. Sus tamaños y precios se conservan.',
        opciones: [{ id: 'si', texto: va ? 'Sí, ponerlos en la tienda' : 'Sí, quitarlos de la tienda', icono: va ? 'bi-check2-all' : 'bi-eye-slash', tono: 'principal' }, { id: 'no', texto: 'Cancelar' }],
      });
      if (r !== 'si') return;
    }
    try {
      for (let i = 0; i < sueltos.length; i += 400) {
        const lote = writeBatch(db);
        const parte = sueltos.slice(i, i + 400);
        parte.forEach(d => lote.update(doc(db, 'perfumes', d.id), d.completo
          ? Object.fromEntries(Object.entries(queda(d)).map(([k, v]) => [`completo.${k}`, v]))
          : { completo: completoNuevo(d) }));
        await lote.commit();
        parte.forEach(d => { if (d.completo) Object.assign(d.completo, queda(d)); else d.completo = completoNuevo(d); });
      }
      const cambios = deshacer ? deshacer.previas : previas.map(f => ({ id: f.id, ...(va ? REVIVE : { activo: false }) }));
      for (const { id, ...c } of cambios) await guardarFicha(id, c);
      anterior = deshacer ? null : { va, l, previas, estaban, texto: va ? `${l.length} perfumes ya están en la tienda` : `Quitaste ${l.length} de la tienda` };
    } catch (e) {
      toast('No se pudieron guardar todos: ' + e.message, 'error');
    }
    pintar();
  }

  function pedirTamano(d) {
    const h = abrirHoja({
      titulo: '¿De cuántos ml es?', sub: d.nombre,
      html: `<input class="form-control" type="number" min="1" inputmode="numeric" placeholder="ej. 90" aria-label="Mililitros">
        <div class="hoja-pie"><button type="button" class="cn-btn lleno">Agregar</button></div>`,
    });
    const inp = h.el.querySelector('input');
    const listo = () => {
      const ml = Math.round(Number(inp.value));
      if (!(ml > 0)) { inp.focus(); return; }
      h.cerrar();
      cambiarTamano(d, ml, true);
    };
    h.el.querySelector('button').addEventListener('click', listo);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); listo(); } });
    inp.focus();
  }

  async function cambiarTamano(d, ml, poner = null) {
    const tiene = tamanosDe(d.completo).map(t => t.ml);
    const va = poner ?? !tiene.includes(ml);
    const tamanos = va ? [...new Set([...tiene, ml])].sort((a, b) => a - b) : tiene.filter(x => x !== ml);
    const cambios = { tamanos };
    if (!va && d.completo.precios?.[`px${ml}`]) cambios[`precios.px${ml}`] = null;
    const espera = guardar(d, cambios);
    pintar();
    await espera;
  }

  cont.addEventListener('click', e => {
    const b = e.target.closest('[data-cr]');
    if (!b) return;
    const d = decants && decants.find(x => x.id === b.closest('[data-id]')?.dataset.id);
    const v = b.dataset.valor;
    switch (b.dataset.cr) {
      case 'filtro': filtro = v; abierto = null; anterior = null; pintar(); break;
      case 'prender': prender(d); break;
      case 'editar': abierto = abierto === d.id ? null : d.id; arriba = null; pintar(); break;
      case 'ficha': editarFicha(fichaDe(d).id); break;
      case 'tamano': cambiarTamano(d, Number(v)); break;
      case 'otro': pedirTamano(d); break;
      case 'estado': { const espera = guardar(d, { disponibilidad: v }); pintar(); espera.catch(() => {}); break; }
      case 'todos-si': todos(true); break;
      case 'todos-no': todos(false); break;
      case 'deshacer': { const a = anterior; anterior = null; todos(!a.va, a); break; }
    }
  });
  // Se cierra al tocar fuera o con Esc. La hoja de "Otro…" cuenta como adentro, y un
  // botón de la lista ya repintada (isConnected) ya hizo lo suyo.
  document.addEventListener('click', e => {
    if (!abierto || !e.target.isConnected || e.target.closest('.cr-fila.abierta, .hoja-capa, .swal2-container')) return;
    cerrar();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !abierto || document.querySelector('.hoja')) return;
    const id = abierto;
    document.activeElement?.blur?.();        // guarda el precio a medio escribir
    cerrar();
    [...cont.querySelectorAll('.cr-fila')].find(f => f.dataset.id === id)?.querySelector('[data-cr="editar"]')?.focus();
  }, true);   // antes que la hoja: con ella abierta, Esc solo cierra la hoja
  cont.addEventListener('change', async e => {
    const inp = e.target.closest('[data-cr-precio]');
    if (!inp) return;
    const d = decants.find(x => x.id === inp.closest('[data-id]').dataset.id);
    const ml = Number(inp.dataset.crPrecio);
    const n = Math.round(Number(inp.value));
    const cambios = { [`precios.px${ml}`]: n > 0 ? n : null };
    // El tamaño se anota aparte: al borrar el precio, la botella sigue ahí.
    if (!(d.completo.tamanos || []).map(Number).includes(ml)) cambios.tamanos = tamanosDe(d.completo).map(t => t.ml);
    if (await guardar(d, cambios)) {
      const sub = inp.closest('.cr-fila').querySelector('.cn-txt small');
      if (sub) sub.textContent = resumen(d);
      toast(n > 0 ? `${esc(d.nombre)}: ${ml} ml a ${pesos(n)}` : `${esc(d.nombre)}: sin precio, van a preguntar`, 'success');
    }
  });

  return {
    async mostrar() {
      if (!decants) {
        try {
          decants = (await cargar()).filter(d => d.archivado !== true && d.activo !== false);
        } catch (e) {
          cont.innerHTML = '<p class="cn-vacio">No se pudieron cargar tus perfumes. Revisa tu conexión y recarga la página.</p>';
          return;
        }
      }
      pintar();
    },
    pintar,
  };
}
