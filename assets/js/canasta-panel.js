/**
 * canasta-panel.js — La canasta del panel (DOM): el cajón de la derecha con un
 * ticket por cliente. Las reglas viven en canasta.js y las ventanitas en hoja.js.
 *
 * Se maneja sin salir de ella: el tamaño se cambia con un toque en el renglón,
 * el perfume se cambia o se agrega desde una lista, y cobrar te dice el cambio.
 * Todo se puede deshacer.
 *
 * Lo guarda en este teléfono: `posCart` (renglones), `posClientId` (a quién le
 * estás agregando), `posClientNames` y `posClientInfo` ({cid: {metodo, estado}}).
 */
import { db, collection, getDocs, doc, getDoc } from './firebase-config.js';
import { toast } from './toast.js';
import { imgCart, imgOPlaceholder } from './cloudinary.js';
import { buscarProductos } from './search-engine.js?v=3';
import { buscarCliente, sugerirClientes } from './clientes-util.js';
import { siguienteClienteId, nombreCliente, sugiereNuevoCliente, resumenPorCliente } from './pos-cliente.js';
import { abrirHoja, preguntar, cerrarDeArriba, escapar as esc } from './hoja.js';
import * as C from './canasta.js';

// ── Lo guardado ──────────────────────────────────────────────────────────────
const lee = (k, vacio) => { try { return JSON.parse(localStorage.getItem(k)) ?? vacio; } catch { return vacio; } };
const leerCart = () => { const c = lee('posCart', []); return Array.isArray(c) ? c : []; };
const nombres = () => lee('posClientNames', {});
const infos = () => lee('posClientInfo', {});
const actual = () => parseInt(localStorage.getItem('posClientId') || '1', 10) || 1;
const indiceClientes = () => lee('fitoClientes', []);
const pesos = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-MX');
const $ = id => document.getElementById(id);
const cidDe = i => Number(i.cartClientId) || 1;

let abiertos = new Set();   // tickets que abriste además del actual

// ── Catálogo ligero (canasta.js): lo dejan listo Perfumes y Ventas al cargar ──
const VIGENCIA = 6 * 60 * 60 * 1000;
let bajando = null;
function bajarCatalogo() {
  if (!bajando) {
    bajando = Promise.all([
      getDocs(collection(db, 'perfumes')), getDocs(collection(db, 'paquetes')), getDocs(collection(db, 'accesorios')),
      getDoc(doc(db, 'config', 'tienda')).catch(() => null),
    ]).then(([p, q, a, t]) => {
      const de = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
      const tienda = t && t.exists() ? t.data() : {};
      C.guardarCatalogo({
        lista: C.indiceCatalogo({ perfumes: de(p), paquetes: de(q), accesorios: de(a) }),
        proExtra: Number(tienda.reforzadaVenta) || C.PRO_EXTRA, descuento: tienda.descuentoCantidad || null,
      });
      pintar();
    }).finally(() => { bajando = null; });
  }
  return bajando;
}
const catalogo = () => C.leerCatalogo() || { t: 0, lista: [], proExtra: C.PRO_EXTRA, descuento: null };
const productoDe = it => catalogo().lista.find(p => p.id === it.id) || null;
/** El catálogo para una lista: el guardado al instante; si es viejo se refresca atrás. */
async function catalogoListo() {
  const c = C.leerCatalogo();
  if (!c || !c.lista.length) { await bajarCatalogo(); return catalogo(); }
  if (Date.now() - c.t > VIGENCIA) bajarCatalogo().catch(() => {});
  return c;
}

// ── Guardar y deshacer ───────────────────────────────────────────────────────
const CLAVES = ['posCart', 'posClientId', 'posClientNames', 'posClientInfo'];
let previo = null;
let relojAviso = 0;

function guardarCart(cart) { localStorage.setItem('posCart', JSON.stringify(cart)); }

/** Hace un cambio, lo pinta y deja "Deshacer" a la mano. */
function cambiar(mensaje, hacer) {
  const foto = Object.fromEntries(CLAVES.map(k => [k, localStorage.getItem(k)]));
  hacer();
  acomodar();
  if (!leerCart().length) reiniciarClientes();
  previo = foto;
  pintar();
  avisar(mensaje);
}
/**
 * Lo que debe seguir siendo cierto después de cualquier cambio: el descuento
 * por cantidad va con lo que lleva cada quien, y "cómo paga / queda a deber" de
 * alguien que ya no lleva nada se borra (si no, lo heredaba el siguiente).
 */
function acomodar() {
  const conf = catalogo().descuento;
  let cart = leerCart();
  const cids = new Set(cart.map(cidDe));
  cids.forEach(cid => {
    if (!C.conDescuento(cart, cid)) return;
    cart = C.ajustarDescuento(cart, cid, conf);
    if (!C.conDescuento(cart, cid)) toast(`${esc(nombreCliente(nombres(), cid))} ya no lleva los decants para el descuento: precio normal`, 'info');
  });
  guardarCart(cart);
  const i = infos();
  const sobran = Object.keys(i).filter(c => !cids.has(Number(c)));
  if (sobran.length) { sobran.forEach(c => delete i[c]); localStorage.setItem('posClientInfo', JSON.stringify(i)); }
}
/** Un cambio sin "Deshacer" (+, −, cómo paga): el que estaba ofrecido ya no aplica. */
function sinDeshacer() {
  previo = null;
  const el = $('cn-aviso');
  if (el) el.hidden = true;
}
function deshacer() {
  if (!previo) return;
  CLAVES.forEach(k => { if (previo[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, previo[k]); });
  previo = null;
  $('cn-aviso').hidden = true;
  pintar();
}
function avisar(mensaje) {
  const el = $('cn-aviso');
  if (!el) return;
  el.querySelector('span').innerHTML = mensaje;
  el.hidden = false;
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { el.hidden = true; }, 6000);
}

/** Cerrar los tickets borra también los nombres: si no, "Cliente 1" amanecía llamándose Juan. */
function reiniciarClientes() {
  localStorage.setItem('posClientId', '1');
  localStorage.removeItem('posClientNames');
  localStorage.removeItem('posClientInfo');
  abiertos = new Set();
}
function ponerInfo(cid, datos) {
  const i = infos();
  i[cid] = { ...(i[cid] || {}), ...datos };
  localStorage.setItem('posClientInfo', JSON.stringify(i));
}
const nuevoCid = () => Math.max(siguienteClienteId(leerCart(), actual()), ...Object.keys(nombres()).map(n => Number(n) + 1));
const hacerActual = cid => { localStorage.setItem('posClientId', String(cid)); };

// ── Agregar (también desde Perfumes) ─────────────────────────────────────────
/**
 * En sobre ruedas se atiende, se arma el decant y se olvida pasar al siguiente
 * cliente: si ya pasó un rato, pregunta de quién es lo que estás agregando.
 */
async function clienteDestino() {
  const cart = leerCart();
  if (!cart.length) { if (!Object.keys(nombres()).length) hacerActual(1); return actual(); }
  const cid = actual();
  if (!sugiereNuevoCliente(cart, cid, Date.now())) return cid;
  const nom = nombreCliente(nombres(), cid);
  const otros = resumenPorCliente(cart, nombres()).filter(c => c.cid !== cid).slice(-3);
  const r = await preguntar({
    titulo: '¿Para quién es?',
    texto: `Pasó un rato desde lo último de <b>${esc(nom)}</b>.`,
    opciones: [
      { id: 'nuevo', texto: 'Cliente nuevo', icono: 'bi-person-plus', tono: 'principal' },
      { id: String(cid), texto: `Sigue ${nom}`, sub: `Lleva ${pesos(C.totalDe(cart, cid).total)}`, icono: 'bi-person-check' },
      ...otros.map(o => ({ id: String(o.cid), texto: o.nombre, sub: `Lleva ${pesos(o.total)}`, icono: 'bi-person' })),
    ],
  });
  if (r === null) return null;   // la cerraste: no se agrega nada
  const destino = r === 'nuevo' ? nuevoCid() : Number(r);
  hacerActual(destino);
  return destino;
}

async function agregarACanasta(item) {
  if (C.restoRepetido(leerCart(), item)) {
    toast(`El resto de ${esc(C.nombreLimpio(item))} ya está en la canasta`, 'error');
    return false;
  }
  const cid = await clienteDestino();
  if (cid === null) return false;
  guardarCart(C.agregar(leerCart(), { ...item, cartClientId: cid }));
  acomodar();
  sinDeshacer();
  pintar();
  // Decir SIEMPRE a quién se le cargó, para no tener que abrir la canasta.
  toast(`Agregado a ${esc(nombreCliente(nombres(), cid))}`, 'success');
  return true;
}

function siguienteCliente() {
  const cart = leerCart();
  if (cart.length && !cart.some(i => cidDe(i) === actual())) {
    toast('Este cliente todavía no lleva nada', 'info');
    return;
  }
  const cid = nuevoCid();
  hacerActual(cid);
  abiertos = new Set();
  pintar();
  $('pos-items').scrollTop = 0;
  toast(`Cliente ${cid} listo`, 'success');
}

// ── Pintar ───────────────────────────────────────────────────────────────────
const foto = (img, clase = 'cn-foto') => `<img class="${clase}" src="${esc(imgOPlaceholder(img, imgCart))}" alt="" loading="lazy">`;

function renglon(it, idx) {
  const prod = productoDe(it);
  const pro = C.esPro(it);
  const cant = Number(it.cant) || 1;
  const especial = C.esEspecial(it.ml);
  const ops = prod ? C.opcionesDe(prod) : [];
  // Resto y sellada: un solo botón encendido. Con los tamaños a la vista, un
  // toque sin querer en "3" volvía decant de $65 una botella de $950.
  const tallas = especial
    ? `<button type="button" class="cn-ml cn-esp on" data-acc="editar" data-i="${idx}" aria-label="${esc(C.etiquetaMl(it.ml))}: tocar para cambiar el tamaño">${it.ml === 'Resto' ? 'Resto' : 'Sellada'} <i class="bi bi-chevron-down"></i></button>`
    : ops.length > 1
    ? ops.map(o => `<button type="button" class="cn-ml${o.ml === String(it.ml) ? ' on' : ''}" data-acc="talla" data-i="${idx}" data-ml="${esc(o.ml)}"
        aria-pressed="${o.ml === String(it.ml)}" aria-label="${esc(C.etiquetaMl(o.ml))}, ${pesos(o.precio)}">${esc(o.ml)}</button>`).join('')
    : '';
  const chipPro = prod && C.admitePro(prod, it.ml)
    ? `<button type="button" class="cn-ml cn-pro${pro ? ' on' : ''}" data-acc="pro" data-i="${idx}" aria-pressed="${pro}" aria-label="Envase PRO">PRO</button>` : '';
  const elegidos = Array.isArray(it.paqueteItems) && it.paqueteItems.length ? it.paqueteItems.map(x => x.nombre).join(', ') : '';
  return `<div class="cn-renglon">
    <button type="button" class="cn-ver" data-acc="editar" data-i="${idx}" aria-label="Editar ${esc(C.nombreLimpio(it))}">
      ${foto(it.imagen)}
      <span class="cn-txt"><b>${esc(C.nombreLimpio(it))}</b>
        <small>${esc(C.etiquetaMl(it.ml))}${pro ? ' <em class="cn-tag">PRO</em>' : ''}${elegidos ? ` · ${esc(elegidos)}` : (it.marca && it.marca !== 'Combos Fitoscents' ? ` · ${esc(it.marca)}` : '')}</small></span>
    </button>
    <button type="button" class="cn-precio" data-acc="precio" data-i="${idx}" aria-label="${pesos(it.precio * cant)}: editar el precio">${it.precioLista != null ? `<del>${pesos(it.precioLista * cant)}</del>` : ''}<span>${pesos(it.precio * cant)}<i class="bi bi-pencil"></i></span>${cant > 1 ? `<small>${cant} × ${pesos(it.precio)}</small>` : ''}</button>
    <div class="cn-acc">
      <div class="cn-tallas" role="group" aria-label="Tamaño (ml)">${tallas}${chipPro}</div>
      <button type="button" class="cn-ico" data-acc="otro-perfume" data-i="${idx}" title="Cambiar por otro perfume" aria-label="Cambiar por otro perfume"><i class="bi bi-arrow-left-right"></i></button>
      <div class="cn-cant"><button type="button" data-acc="menos" data-i="${idx}" aria-label="${cant > 1 ? 'Uno menos' : 'Quitar'}"><i class="bi ${cant > 1 ? 'bi-dash' : 'bi-trash3'}"></i></button><b>${cant}</b><button type="button" data-acc="mas" data-i="${idx}" aria-label="Uno más"${it.ml === 'Resto' ? ' disabled title="Solo hay un resto por botella"' : ''}><i class="bi bi-plus"></i></button></div>
    </div>
  </div>`;
}

const METODOS = [['efectivo', 'Efectivo', 'bi-cash-coin'], ['transferencia', 'Transferencia', 'bi-bank'], ['tarjeta', 'Tarjeta', 'bi-credit-card']];

function ticket(cart, cid, esActual, conf) {
  const mios = cart.map((it, i) => [it, i]).filter(([it]) => cidDe(it) === cid);
  const noms = nombres();
  const nom = nombreCliente(noms, cid);
  const recurrente = noms[cid] ? buscarCliente(indiceClientes(), noms[cid]) : null;
  const t = C.totalDe(cart, cid);
  const inf = infos()[cid] || {};
  const abierto = esActual || abiertos.has(cid);
  const d = C.descuentoDe(cart, cid, conf);
  const marcas = [
    inf.estado === 'pendiente' ? '<em class="cn-tag debe">Debe</em>' : '',
    recurrente ? `<i class="bi bi-star-fill"></i> ${recurrente.compras} ${recurrente.compras === 1 ? 'compra' : 'compras'}` : '',
    `${t.piezas} ${t.piezas === 1 ? 'pieza' : 'piezas'}`,
    inf.metodo && inf.metodo !== 'efectivo' ? METODOS.find(m => m[0] === inf.metodo)?.[1] : '',
  ].filter(Boolean).join(' · ');
  const cab = `<header class="cn-th">
      <button type="button" class="cn-cli" data-acc="cliente" data-cid="${cid}" aria-label="Cambiar el nombre de ${esc(nom)}">
        <span class="cn-ini">${esc(noms[cid] ? nom.charAt(0).toUpperCase() : cid)}</span>
        <span class="cn-txt"><b>${esc(nom)} <i class="bi bi-pencil"></i></b><small>${marcas}</small></span>
      </button>
      ${mios.length ? `<button type="button" class="cn-total" data-acc="cobrar" data-cid="${cid}" aria-label="Cobrar a ${esc(nom)}: ${pesos(t.total)}">${t.normal !== t.total ? `<del>${pesos(t.normal)}</del>` : ''}<span>${pesos(t.total)}</span></button>` : `<span class="cn-total">${pesos(0)}</span>`}
      ${esActual ? '' : `<button type="button" class="cn-ico" data-acc="abrir" data-cid="${cid}" aria-expanded="${abierto}" aria-label="${abierto ? 'Cerrar' : 'Ver'} lo de ${esc(nom)}"><i class="bi bi-chevron-${abierto ? 'up' : 'down'}"></i></button>`}
    </header>`;
  if (!abierto) {
    return `<section class="cn-ticket cerrado">${cab}<button type="button" class="cn-resumen" data-acc="abrir" data-cid="${cid}">${mios.map(([it]) =>
      esc(`${Number(it.cant) > 1 ? it.cant + '× ' : ''}${C.nombreLimpio(it)} ${C.esEspecial(it.ml) ? C.etiquetaMl(it.ml).toLowerCase() : it.ml + (/ud/.test(it.ml) ? '' : ' ml')}`)).join(' · ')}</button></section>`;
  }
  const promo = d.falta > 0 ? `<button type="button" class="cn-promo" data-acc="descuento" data-cid="${cid}"><i class="bi bi-stars"></i><span>Lleva ${d.piezas} decants: le toca <b>${d.pct}%</b></span><em>Descontar ${pesos(d.falta)}</em></button>` : '';
  return `<section class="cn-ticket${esActual ? ' actual' : ''}">${cab}
      ${mios.length ? mios.map(([it, i]) => renglon(it, i)).join('') : '<p class="cn-vacio">Todavía no lleva nada.</p>'}
      ${promo}
      <div class="cn-tpie">
        <button type="button" class="cn-btn" data-acc="agregar" data-cid="${cid}"><i class="bi bi-plus-lg"></i> Perfume</button>
        ${mios.length ? `<button type="button" class="cn-btn" data-acc="cobrar" data-cid="${cid}"><i class="bi bi-cash-coin"></i> Cobrar</button>` : ''}
        ${esActual
    ? (mios.length ? '<button type="button" class="cn-btn lleno" data-acc="siguiente">Siguiente <i class="bi bi-arrow-right"></i></button>' : '')
    : `<button type="button" class="cn-btn" data-acc="seguir" data-cid="${cid}">Atender</button>`}
      </div>
    </section>`;
}

function pintar() {
  const cart = leerCart();
  const n = cart.reduce((s, i) => s + (Number(i.cant) || 1), 0);
  const badge = $('pos-badge');
  if (badge) badge.textContent = n;
  const cont = $('pos-items');
  if (!cont) return;
  const cids = [...new Set(cart.map(cidDe))].sort((a, b) => b - a);
  const act = actual();
  const total = cart.reduce((s, i) => s + (Number(i.precio) || 0) * (Number(i.cant) || 1), 0);
  $('pos-total').textContent = pesos(total);
  $('cn-conteo').textContent = cart.length
    ? `${cids.length} ${cids.length === 1 ? 'cliente' : 'clientes'} · ${n} ${n === 1 ? 'pieza' : 'piezas'}` : 'Vacía';
  $('cn-vaciar').hidden = !cart.length;
  $('cn-registrar').disabled = !cart.length;
  const conf = catalogo().descuento;
  if (!cart.length && !Object.keys(nombres()).length) {
    cont.innerHTML = `<div class="cn-nada"><i class="bi bi-bag"></i><p>Tu canasta está vacía</p>
      <button type="button" class="cn-btn lleno" data-acc="agregar" data-cid="${act}"><i class="bi bi-plus-lg"></i> Agregar perfume</button></div>`;
    return;
  }
  // El que atiendes va arriba; los demás, del más reciente al primero.
  const y = cont.scrollTop;
  cont.innerHTML = ticket(cart, act, true, conf)
    + (cids.some(c => c !== act) ? `<h5 class="cn-sep">Los demás</h5>${cids.filter(c => c !== act).map(c => ticket(cart, c, false, conf)).join('')}` : '');
  cont.scrollTop = y;
}

// ── Cambiar tamaño (un toque en el renglón) ──────────────────────────────────
/** Con varias piezas pregunta si cambian todas o solo una. null = lo cancelaste. */
async function cuantas(it, titulo) {
  const cant = Number(it.cant) || 1;
  if (cant < 2) return 1;
  const r = await preguntar({
    titulo, texto: `Lleva ${cant} de <b>${esc(C.nombreLimpio(it))}</b>.`,
    opciones: [{ id: '1', texto: 'Solo 1', sub: cant === 2 ? 'El otro se queda igual' : `Los otros ${cant - 1} se quedan igual`, icono: 'bi-1-circle' },
      { id: 'todas', texto: cant === 2 ? 'Los 2' : `Los ${cant}`, icono: 'bi-collection' }],
  });
  return r === null ? null : r === '1' ? 1 : cant;
}

async function cambiarTalla(idx, ml, pro) {
  const it = leerCart()[idx];
  const prod = it && productoDe(it);
  if (!prod) return;
  const quierePro = pro ?? (C.esPro(it) && C.admitePro(prod, ml));
  if (String(it.ml) === String(ml) && C.esPro(it) === quierePro) return;
  const nombre = `${C.etiquetaMl(ml)}${quierePro ? ' PRO' : ''}`;
  const n = await cuantas(it, `¿Cuántos a ${nombre}?`);
  if (n === null) return;
  cambiar(`<b>${esc(C.nombreLimpio(it))}</b> ahora de ${esc(nombre)}`,
    () => guardarCart(C.cambiarTamano(leerCart(), idx, { ml, pro: quierePro }, prod, { extra: catalogo().proExtra, cuantas: n })));
}

// ── Elegir perfume: para agregar o para cambiar ──────────────────────────────
const ESTADO = { agotado: '<em class="cn-tag debe">Agotado</em>', por_acabarse: '<em class="cn-tag">Queda poco</em>' };

/** Los perfumes de un paquete personalizado. Devuelve [{id, nombre}] o null. */
export function elegirDelPaquete(prod) {
  return new Promise(ok => {
    const max = prod.elegir;
    const marcados = new Set();
    abrirHoja({
      titulo: prod.nombre, sub: max === 1 ? 'Marca el que se lleva' : `Marca los ${max} que se lleva`,
      html: `<div class="hoja-lista">${prod.items.map((i, n) => `<button type="button" class="cn-op" data-n="${n}" aria-pressed="false"><i class="bi bi-circle"></i><span class="cn-txt"><b>${esc(i.nombre)}</b></span></button>`).join('')}</div>
        <div class="hoja-pie"><button type="button" class="cn-btn lleno" data-listo disabled>Faltan ${max}</button></div>`,
      alMontar: (el, h) => el.addEventListener('click', e => {
        const b = e.target.closest('[data-n]');
        if (e.target.closest('[data-listo]')) { h.cerrar([...marcados].map(n => prod.items[n])); return; }
        if (!b) return;
        const n = Number(b.dataset.n);
        if (marcados.has(n)) marcados.delete(n);
        else { if (marcados.size >= max) { if (max > 1) { toast(`Son ${max}: quita uno primero`, 'info'); return; } marcados.clear(); } marcados.add(n); }
        el.querySelectorAll('[data-n]').forEach(x => {
          const on = marcados.has(Number(x.dataset.n));
          x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
          x.querySelector('i').className = `bi ${on ? 'bi-check-circle-fill' : 'bi-circle'}`;
        });
        const falta = max - marcados.size, listo = el.querySelector('[data-listo]');
        listo.disabled = falta > 0;
        listo.textContent = falta > 0 ? `Falta${falta > 1 ? 'n' : ''} ${falta}` : 'Listo';
      }),
      alCerrar: r => ok(r ?? null),
    });
  });
}

/**
 * La lista de perfumes con búsqueda. Para cambiar uno (`idx`), cada renglón
 * enseña su precio en el mismo tamaño y tocarlo lo cambia. Para agregar, cada
 * tamaño es un botón: se pueden agregar varios sin cerrar.
 */
async function elegirPerfume({ idx = null, cid = null }) {
  const it = idx != null ? leerCart()[idx] : null;
  const h = abrirHoja({
    titulo: it ? `¿Por cuál cambias ${C.nombreLimpio(it)}?` : `Agregar a ${nombreCliente(nombres(), cid)}`,
    sub: it ? `Se queda en ${C.etiquetaMl(it.ml)}${C.esPro(it) ? ' PRO' : ''}` : 'Toca el tamaño para agregarlo',
    clase: 'hoja-alta',
    html: `<label class="hoja-buscar"><i class="bi bi-search"></i><input type="search" placeholder="Busca perfume o marca…" autocomplete="off" enterkeyhint="search" aria-label="Buscar perfume"></label>
      <div class="hoja-lista"><p class="cn-vacio">Cargando perfumes…</p></div>`,
  });
  let cat;
  try { cat = await catalogoListo(); } catch (e) {
    h.el.querySelector('.hoja-lista').innerHTML = '<p class="cn-vacio">No se pudieron cargar los perfumes. Revisa tu señal e intenta de nuevo.</p>';
    return;
  }
  const lista = h.el.querySelector('.hoja-lista');
  const input = h.el.querySelector('input');
  const extra = cat.proExtra;

  const fila = p => {
    const quien = `${foto(p.imagen)}<span class="cn-txt"><b>${esc(p.nombre)}</b><small>${esc(p.marca)} ${ESTADO[p.estado] || ''}</small></span>`;
    if (it && C.esEspecial(it.ml) && p.tipo === 'perfume') {
      return `<button type="button" class="cn-op" data-cambiar="${esc(p.id)}">${quien}
        <span class="cn-precio">${it.ml === 'Completo' && p.sellada ? pesos(p.sellada) : '<small>tú pones el precio</small>'}</span></button>`;
    }
    if (it) {
      const t = C.tamanoParecido(p, it.ml);
      if (!t) return '';
      const precio = C.precioDe(p, t.ml, C.esPro(it), extra);
      const dif = precio - (Number(it.precioLista ?? it.precio) || 0);
      return `<button type="button" class="cn-op" data-cambiar="${esc(p.id)}">${quien}
        <span class="cn-precio">${pesos(precio)}<small>${t.exacto ? (dif ? `${dif > 0 ? '+' : '−'}${pesos(Math.abs(dif))}` : 'mismo precio') : `solo en ${esc(C.etiquetaMl(t.ml))}`}</small></span></button>`;
    }
    const enTicket = leerCart().filter(i => cidDe(i) === cid && i.id === p.id);
    return `<div class="cn-op suelto">${quien}<div class="cn-agrega">${C.opcionesDe(p).map(o => {
      const n = enTicket.filter(i => String(i.ml) === o.ml).reduce((s, i) => s + (Number(i.cant) || 1), 0);
      return `<button type="button" data-agregar="${esc(p.id)}" data-ml="${esc(o.ml)}"${n ? ' class="on"' : ''}><b>${/ud/.test(o.ml) ? '1 pza' : `${esc(o.ml)} ml`}</b>${pesos(o.precio)}${n ? `<i>${n}</i>` : ''}</button>`;
    }).join('')}</div></div>`;
  };
  const grupo = (t, ps) => (ps.length ? `<h5 class="cn-sep">${t}</h5>${ps.map(fila).join('')}` : '');
  const pintarLista = () => {
    const q = input.value.trim();
    if (q) {
      const { lista: res } = buscarProductos(cat.lista.filter(p => !it || p.id !== it.id), q, { limite: 30, agotado: p => p.estado === 'agotado' });
      lista.innerHTML = res.map(fila).join('') || `<p class="cn-vacio">Nada con “${esc(q)}”.</p>`;
      return;
    }
    if (it) {
      const s = C.sugeridos(cat.lista, it);
      lista.innerHTML = grupo('Parecidos', s.parecidos) + grupo('Los más vistos', s.populares);
      return;
    }
    const recientes = [...new Set([...leerCart()].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).map(i => i.id))].slice(0, 5)
      .map(id => cat.lista.find(p => p.id === id)).filter(Boolean);
    const vistos = new Set(recientes.map(p => p.id));
    const mas = [...cat.lista].filter(p => !vistos.has(p.id) && p.estado !== 'agotado' && p.tipo === 'perfume').sort((a, b) => b.clicks - a.clicks).slice(0, 12);
    lista.innerHTML = grupo('Lo que llevas vendido hoy', recientes) + grupo('Los más vistos', mas) + grupo('Paquetes', cat.lista.filter(p => p.tipo === 'paquete')) + grupo('Accesorios', cat.lista.filter(p => p.tipo === 'accesorio'));
  };
  input.addEventListener('input', () => { pintarLista(); lista.scrollTop = 0; });
  pintarLista();
  // En la computadora se escribe de una vez; en el teléfono primero ves las
  // sugerencias, sin que el teclado tape la lista.
  if (window.matchMedia('(hover: hover)').matches) input.focus();

  lista.addEventListener('click', async e => {
    const c = e.target.closest('[data-cambiar]'), a = e.target.closest('[data-agregar]');
    if (!c && !a) return;
    const p = cat.lista.find(x => x.id === (c ? c.dataset.cambiar : a.dataset.agregar));
    if (!p) return;
    let elegidos = null;
    if (p.elegir) { elegidos = await elegirDelPaquete(p); if (!elegidos) return; }
    if (c) {
      const n = await cuantas(it, '¿Cuántos cambias?');
      if (n === null) return;
      if (C.esEspecial(it.ml) && p.tipo === 'perfume') {
        const especial = await pedirPrecioEspecial({ ml: it.ml, nombre: p.nombre, precio: it.ml === 'Completo' ? (p.sellada || '') : '' });
        if (!especial) return;
        h.cerrar();
        cambiar(`${esc(C.nombreLimpio(it))} → <b>${esc(p.nombre)}</b> (${esc(C.etiquetaMl(it.ml).toLowerCase())})`,
          () => guardarCart(C.cambiarPerfume(leerCart(), idx, p, { cuantas: n, especial })));
        return;
      }
      h.cerrar();
      const t = C.tamanoParecido(p, it.ml);
      cambiar(`${esc(C.nombreLimpio(it))} → <b>${esc(p.nombre)}</b>${t.exacto ? '' : ` (de ${esc(C.etiquetaMl(t.ml))})`}`,
        () => guardarCart(C.cambiarPerfume(leerCart(), idx, p, { extra, cuantas: n, elegidos })));
      return;
    }
    cambiar(`<b>${esc(p.nombre)}</b> ${esc(C.etiquetaMl(a.dataset.ml))} agregado`,
      () => guardarCart(C.agregar(leerCart(), C.itemDe(p, a.dataset.ml, { cid, extra, elegidos }))));
    const y = lista.scrollTop;
    pintarLista();
    lista.scrollTop = y;
  });
}

// ── Precio de una botella sellada o del resto ────────────────────────────────
/** Pide precio (y lo que te costó, si es sellada) en una sola ventana. */
export function pedirPrecioEspecial({ ml, nombre = '', precio = '', costo = '' }) {
  return new Promise(ok => {
    abrirHoja({
      titulo: C.etiquetaMl(ml), sub: nombre,
      html: `<label class="cn-campo"><span>¿En cuánto la vendes?</span><span class="cn-pesos"><i>$</i><input type="number" inputmode="numeric" min="0" id="cn-esp-precio" value="${esc(precio)}" placeholder="0"></span></label>
        ${ml === 'Completo' ? `<label class="cn-campo"><span>¿Cuánto te costó? <small>para que tu ganancia salga bien</small></span><span class="cn-pesos"><i>$</i><input type="number" inputmode="numeric" min="0" id="cn-esp-costo" value="${esc(costo)}" placeholder="Opcional"></span></label>` : ''}
        <div class="hoja-pie"><button type="button" class="cn-btn lleno" data-listo>Listo</button></div>`,
      alMontar: (el, h) => {
        const p = el.querySelector('#cn-esp-precio');
        const listo = () => {
          if (p.value === '' || !(Number(p.value) >= 0)) { p.closest('.cn-pesos').classList.add('falta'); p.focus(); return; }
          h.cerrar({ precio: Number(p.value), costo: el.querySelector('#cn-esp-costo')?.value ?? '' });
        };
        el.querySelector('[data-listo]').addEventListener('click', listo);
        el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); listo(); } });
        p.focus();
      },
      alCerrar: r => ok(r && typeof r === 'object' ? r : null),
    });
  });
}

// ── "Dame 400 y se arma": el lapicito del precio ─────────────────────────────
let edicion = null;   // el precio que se está escribiendo: { guardar }

/** El precio se vuelve una casilla ahí mismo; el tamaño y lo demás no se mueven. */
function editarPrecio(boton) {
  const idx = Number(boton.dataset.i), it = leerCart()[idx];
  if (!it) return;
  const cant = Number(it.cant) || 1, ahora = it.precio * cant;
  const caja = document.createElement('span');
  caja.className = 'cn-precio cn-editando';
  caja.innerHTML = `<span class="cn-pesos"><i>$</i><input type="number" inputmode="numeric" enterkeyhint="done" min="0" value="${ahora}" aria-label="Total que te paga por ${esc(C.nombreLimpio(it))}"></span>${cant > 1 ? `<small>por los ${cant}</small>` : ''}`;
  boton.replaceWith(caja);
  const input = caja.querySelector('input');
  const terminar = guardar => {
    if (edicion !== esta) return;
    edicion = null;
    const v = Math.round(Number(input.value));
    if (!guardar || input.value === '' || !(v >= 0) || v === ahora) { pintar(); return; }
    cambiar(`<b>${esc(C.nombreLimpio(it))}</b> se queda en ${pesos(v)}`,
      () => guardarCart(cant > 1 ? C.dejarRenglonEn(leerCart(), idx, v) : C.cambiarPrecio(leerCart(), idx, v)));
  };
  const esta = { guardar: () => terminar(true) };
  edicion = esta;
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); terminar(true); }
    if (e.key === 'Escape') { e.stopPropagation(); terminar(false); }
  });
  // Tocar otra cosa también guarda, pero tantito después: si se repinta en ese
  // momento, el botón que tocaste desaparece y se come el toque (ver `alTocar`).
  input.addEventListener('blur', () => setTimeout(() => terminar(true), 250));
  input.focus();
  input.select();
}

/** Un toque en la canasta. Si había un precio a medio escribir, primero se guarda. */
function alTocar(b) {
  if (edicion) {
    const antes = b.dataset.i != null ? leerCart()[Number(b.dataset.i)] : null;
    edicion.guardar();
    // Guardar un precio puede partir un renglón: se busca otra vez el que tocaste.
    if (antes) {
      const i = leerCart().findIndex(x => x.addedAt === antes.addedAt && x.id === antes.id);
      if (i < 0) return;
      b = document.querySelector(`#pos-items [data-acc="${b.dataset.acc}"][data-i="${i}"]${b.dataset.ml ? `[data-ml="${CSS.escape(b.dataset.ml)}"]` : ''}`) || b;
    }
  }
  if (!b.disabled) ACCIONES[b.dataset.acc]?.(b);
}

// ── Todo lo de un renglón ────────────────────────────────────────────────────
function editarRenglon(idx) {
  const it = leerCart()[idx];
  if (!it) return;
  const prod = productoDe(it);
  const cant = Number(it.cant) || 1;
  const extra = catalogo().proExtra;
  const pro = C.esPro(it);
  const otros = resumenPorCliente(leerCart(), nombres()).filter(c => c.cid !== cidDe(it));
  let solo = cant > 1 ? 1 : 0;   // 0 = todas las piezas
  const n = () => (solo ? 1 : cant);
  const esPerfume = !!prod && prod.tipo === 'perfume';

  const h = abrirHoja({
    titulo: C.nombreLimpio(it), sub: `${C.etiquetaMl(it.ml)}${pro ? ' PRO' : ''} · ${pesos(it.precio)} · ${nombreCliente(nombres(), cidDe(it))}`,
    html: `
      ${cant > 1 ? `<div class="cn-seg" role="group" aria-label="Cuántas piezas cambian"><button type="button" class="on" data-solo="1">Cambiar solo 1</button><button type="button" data-solo="0">${cant === 2 ? 'Las 2' : `Las ${cant}`}</button></div>` : ''}
      ${prod && C.opcionesDe(prod).length ? `<h5 class="cn-sep">Tamaño</h5><div class="cn-tams">${C.opcionesDe(prod).map(o => `
        <button type="button" data-h="talla" data-ml="${esc(o.ml)}" class="${!pro && o.ml === String(it.ml) ? 'on' : ''}"><b>${esc(C.etiquetaMl(o.ml))}</b>${pesos(o.precio)}</button>
        ${C.admitePro(prod, o.ml) ? `<button type="button" data-h="talla" data-ml="${esc(o.ml)}" data-pro="1" class="${pro && o.ml === String(it.ml) ? 'on' : ''}"><b>${esc(o.ml)} ml PRO</b>${pesos(o.precio + extra)}</button>` : ''}`).join('')}
        ${esPerfume ? C.ESPECIALES.map(e => `<button type="button" data-h="especial" data-ml="${e}" class="${it.ml === e ? 'on' : ''}"><b>${C.etiquetaMl(e)}</b>tú pones el precio</button>`).join('') : ''}</div>` : ''}
      <h5 class="cn-sep">Precio de cada uno</h5>
      <div class="cn-pre"><button type="button" class="cn-ico" data-h="baja" aria-label="5 pesos menos">−5</button>
        <span class="cn-pesos"><i>$</i><input type="number" inputmode="numeric" min="0" value="${it.precio}" id="cn-precio" aria-label="Precio"></span>
        <button type="button" class="cn-ico" data-h="sube" aria-label="5 pesos más">+5</button>
        <button type="button" class="cn-btn" data-h="precio">Poner</button></div>
      ${it.precioLista != null ? `<button type="button" class="cn-link" data-h="normal">Regresar a ${pesos(it.precioLista)}</button>` : ''}
      <h5 class="cn-sep">Es para</h5>
      <div class="cn-chips">${otros.map(o => `<button type="button" data-h="mover" data-cid="${o.cid}">${esc(o.nombre)}</button>`).join('')}
        <button type="button" data-h="mover" data-cid="nuevo"><i class="bi bi-person-plus"></i> Cliente nuevo</button></div>
      <div class="hoja-ops">
        <button type="button" class="hoja-op" data-h="perfume"><i class="bi bi-arrow-left-right"></i><span><b>Cambiar por otro perfume</b><small>${C.esEspecial(it.ml) ? `También ${esc(C.etiquetaMl(it.ml).toLowerCase())}` : 'En el mismo tamaño'}</small></span></button>
        <button type="button" class="hoja-op peligro" data-h="quitar"><i class="bi bi-trash3"></i><span><b>Quitar${cant > 1 ? ' todas' : ''}</b></span></button>
      </div>`,
  });
  const nombre = `<b>${esc(C.nombreLimpio(it))}</b>`;
  const input = h.el.querySelector('#cn-precio');
  const ponerPrecio = v => {
    h.cerrar();
    cambiar(`${nombre} a ${pesos(v)}`, () => guardarCart(C.cambiarPrecio(leerCart(), idx, v, { cuantas: n() })));
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value !== '') ponerPrecio(input.value); });
  h.el.addEventListener('click', async e => {
    const s = e.target.closest('[data-solo]');
    if (s) {
      solo = Number(s.dataset.solo);
      h.el.querySelectorAll('[data-solo]').forEach(b => b.classList.toggle('on', b === s));
      return;
    }
    const b = e.target.closest('[data-h]');
    if (!b) return;
    const q = b.dataset.h;
    if (q === 'baja' || q === 'sube') { input.value = Math.max(0, (Number(input.value) || 0) + (q === 'sube' ? 5 : -5)); return; }
    if (q === 'precio') { if (input.value !== '') ponerPrecio(input.value); return; }
    if (q === 'normal') { ponerPrecio(it.precioLista); return; }
    if (q === 'especial') {
      const r = await pedirPrecioEspecial({ ml: b.dataset.ml, nombre: C.nombreLimpio(it), precio: it.ml === b.dataset.ml ? it.precio : (b.dataset.ml === 'Completo' && prod?.sellada) || '', costo: it.costoCompleto ?? '' });
      if (!r) return;
      h.cerrar();
      cambiar(`${nombre}: ${esc(C.etiquetaMl(b.dataset.ml).toLowerCase())} a ${pesos(r.precio)}`,
        () => guardarCart(C.ponerEspecial(leerCart(), idx, { ml: b.dataset.ml, ...r }, { cuantas: n() })));
      return;
    }
    h.cerrar();
    if (q === 'talla') {
      const conPro = b.dataset.pro === '1';
      cambiar(`${nombre} ahora de ${esc(C.etiquetaMl(b.dataset.ml))}${conPro ? ' PRO' : ''}`,
        () => guardarCart(C.cambiarTamano(leerCart(), idx, { ml: b.dataset.ml, pro: conPro }, prod, { extra, cuantas: n() })));
    } else if (q === 'mover') {
      const cid = b.dataset.cid === 'nuevo' ? nuevoCid() : Number(b.dataset.cid);
      cambiar(`${nombre} pasó a ${esc(nombreCliente(nombres(), cid))}`, () => {
        guardarCart(C.moverACliente(leerCart(), idx, cid, { cuantas: n() }));
        abiertos.add(cid);
      });
    } else if (q === 'perfume') elegirPerfume({ idx });
    else if (q === 'quitar') cambiar(`Quitaste ${nombre}`, () => guardarCart(C.quitar(leerCart(), idx)));
  });
}

// ── El cliente: su nombre ────────────────────────────────────────────────────
const cuando = t => (t ? new Date(t).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');

function editarCliente(cid) {
  const cart = leerCart();
  const noms = nombres();
  const lleva = C.totalDe(cart, cid);
  const otros = resumenPorCliente(cart, noms).filter(c => c.cid !== cid);
  const h = abrirHoja({
    titulo: '¿Quién es?', sub: `${nombreCliente(noms, cid)} · lleva ${pesos(lleva.total)}`,
    clase: 'hoja-alta',
    html: `<label class="hoja-buscar"><i class="bi bi-person"></i><input type="text" value="${esc(noms[cid] || '')}" placeholder="Escribe su nombre…" autocomplete="off" autocapitalize="words" enterkeyhint="done" aria-label="Nombre del cliente"></label>
      <div class="hoja-lista"></div>
      ${otros.length && lleva.piezas ? `<h5 class="cn-sep">¿Es el mismo que otro? Junta sus cuentas</h5><div class="cn-chips">${otros.map(o => `<button type="button" data-juntar="${o.cid}">${esc(o.nombre)} · ${pesos(o.total)}</button>`).join('')}</div>` : ''}
      ${lleva.piezas ? '<button type="button" class="hoja-op peligro" data-quitar><i class="bi bi-person-x"></i><span><b>Quitar a este cliente</b><small>Ya no se llevó nada</small></span></button>' : ''}`,
  });
  const input = h.el.querySelector('input');
  const lista = h.el.querySelector('.hoja-lista');
  const guardar = nombre => {
    h.cerrar();
    const n = String(nombre || '').trim();
    // Avisar ahora y no hasta registrar, cuando ya se fue con el perfume.
    if (n && lee('fitoListaNegra', []).some(x => String(x).trim().toLowerCase() === n.toLowerCase())) {
      toast(`${esc(n)} está en tu lista negra: no te dejará registrar la venta`, 'error', 6000);
    }
    if (n === (noms[cid] || '')) return;
    cambiar(n ? `Cliente ${cid} es <b>${esc(n)}</b>` : `Se quedó como Cliente ${cid}`, () => {
      const t = nombres();
      if (n) t[cid] = n; else delete t[cid];
      localStorage.setItem('posClientNames', JSON.stringify(t));
    });
  };
  const pintarLista = () => {
    const q = input.value.trim();
    const idx = indiceClientes();
    const igual = buscarCliente(idx, q);
    const res = q ? sugerirClientes(idx, q, 6) : idx.slice(0, 5);
    lista.innerHTML = `${q && !igual ? `<button type="button" class="cn-op" data-nombre="${esc(q)}"><span class="cn-ini">${esc(q.charAt(0).toUpperCase())}</span><span class="cn-txt"><b>${esc(q)}</b><small>Cliente nuevo</small></span><em class="cn-usar">Usar</em></button>` : ''}
      ${!q && res.length ? '<h5 class="cn-sep">Te compraron hace poco</h5>' : ''}
      ${res.map(c => `<button type="button" class="cn-op" data-nombre="${esc(c.nombre)}"><span class="cn-ini">${esc(c.nombre.charAt(0).toUpperCase())}</span><span class="cn-txt"><b>${esc(c.nombre)}</b><small><i class="bi bi-star-fill"></i> ${c.compras} ${c.compras === 1 ? 'compra' : 'compras'}${c.ultimoPerfume ? ` · ${esc(c.ultimoPerfume)}` : ''}${c.ultima ? ` · ${cuando(c.ultima)}` : ''}</small></span></button>`).join('')}
      ${noms[cid] ? `<button type="button" class="cn-link" data-nombre="">Quitar el nombre (dejar “Cliente ${cid}”)</button>` : ''}`;
  };
  input.addEventListener('input', pintarLista);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); guardar(buscarCliente(indiceClientes(), input.value)?.nombre || input.value); } });
  pintarLista();
  input.focus();
  input.select();
  h.el.addEventListener('click', e => {
    const nom = e.target.closest('[data-nombre]'), jun = e.target.closest('[data-juntar]');
    if (nom) { guardar(nom.dataset.nombre); return; }
    if (jun) {
      const a = Number(jun.dataset.juntar);
      h.cerrar();
      cambiar(`Todo junto con <b>${esc(nombreCliente(noms, a))}</b>`, () => {
        guardarCart(C.juntarClientes(leerCart(), cid, a));
        const t = nombres();
        if (t[cid] && !t[a]) t[a] = t[cid];
        delete t[cid];
        localStorage.setItem('posClientNames', JSON.stringify(t));
        // Si alguno quedaba a deber, la cuenta junta también (se ve "Debe" y se puede quitar en Cobrar).
        const de = infos()[cid] || {}, para = infos()[a] || {};
        const junta = { metodo: para.metodo || de.metodo, estado: [de.estado, para.estado].includes('pendiente') ? 'pendiente' : para.estado };
        if (junta.metodo || junta.estado) ponerInfo(a, junta);
        if (actual() === cid) hacerActual(a); else abiertos.add(a);
      });
    } else if (e.target.closest('[data-quitar]')) {
      h.cerrar();
      cambiar(`Quitaste a <b>${esc(nombreCliente(noms, cid))}</b>`, () => {
        guardarCart(C.quitarCliente(leerCart(), cid));
        const t = nombres(); delete t[cid];
        localStorage.setItem('posClientNames', JSON.stringify(t));
        const queda = leerCart().map(cidDe);
        if (actual() === cid && queda.length) hacerActual(Math.max(...queda));
      });
    }
  });
}

// ── Cobrar: método, cambio y "¿en cuánto me los dejas?" ──────────────────────
function cobrar(cid) {
  const h = abrirHoja({ titulo: `Cobrar a ${nombreCliente(nombres(), cid)}`, clase: 'hoja-cobro' });
  let paga = '';
  const pintarCobro = () => {
    const cart = leerCart();
    const t = C.totalDe(cart, cid);
    const d = C.descuentoDe(cart, cid, catalogo().descuento);
    const inf = infos()[cid] || {};
    const metodo = inf.metodo || 'efectivo';
    const debe = inf.estado === 'pendiente';
    h.el.innerHTML = `
      <div class="cn-grande">${t.normal !== t.total ? `<del>${pesos(t.normal)}</del>` : ''}<b>${pesos(t.total)}</b><small>${t.piezas} ${t.piezas === 1 ? 'pieza' : 'piezas'}</small></div>
      <div class="cn-seg" role="group" aria-label="Cómo paga">${METODOS.map(([v, n, i]) => `<button type="button" data-metodo="${v}" class="${v === metodo ? 'on' : ''}"><i class="bi ${i}"></i> ${n}</button>`).join('')}</div>
      ${metodo === 'efectivo' && !debe ? `<h5 class="cn-sep">¿Con cuánto te paga?</h5>
        <div class="cn-chips">${C.billetes(t.total).map(b => `<button type="button" data-paga="${b}" class="${Number(paga) === b ? 'on' : ''}">${pesos(b)}</button>`).join('')}
          <span class="cn-pesos chico"><i>$</i><input type="number" inputmode="numeric" min="0" id="cn-paga" value="${esc(paga)}" placeholder="Otro" aria-label="Con cuánto paga"></span></div>
        <p class="cn-cambio" aria-live="polite"></p>` : ''}
      <h5 class="cn-sep">Dejárselo en menos</h5>
      <div class="cn-chips">${d.falta > 0 ? `<button type="button" class="oro" data-desc>${d.pct}% por ${d.piezas} decants: ${pesos(t.total - d.falta)}</button>` : ''}
        ${C.redondeos(t.total).map(r => `<button type="button" data-dejar="${r}">${pesos(r)}</button>`).join('')}
        <span class="cn-pesos chico"><i>$</i><input type="number" inputmode="numeric" min="0" id="cn-dejar" placeholder="Otro" aria-label="Dejar en"></span></div>
      ${t.normal !== t.total ? `<button type="button" class="cn-link" data-normal>Regresar a ${pesos(t.normal)}</button>` : ''}
      <label class="cn-check"><input type="checkbox" id="cn-debe"${debe ? ' checked' : ''}><span><b>Me lo queda a deber</b><small>Se guarda como pendiente</small></span></label>
      <div class="hoja-pie"><button type="button" class="cn-btn" data-cerrar>Listo</button>${cid === actual() ? '<button type="button" class="cn-btn lleno" data-sig>Listo, siguiente cliente <i class="bi bi-arrow-right"></i></button>' : ''}</div>`;
    decirCambio();
  };
  const decirCambio = () => {
    const el = h.el.querySelector('.cn-cambio');
    if (!el) return;
    const dif = Number(paga) - C.totalDe(leerCart(), cid).total;
    el.className = `cn-cambio${paga === '' ? '' : dif < 0 ? ' falta' : ' bien'}`;
    el.innerHTML = paga === '' ? 'Toca con cuánto paga y te digo el cambio.' : dif < 0 ? `Le faltan <b>${pesos(-dif)}</b>` : dif === 0 ? 'Exacto, <b>sin cambio</b>' : `Dale de cambio <b>${pesos(dif)}</b>`;
  };
  pintarCobro();
  h.el.addEventListener('input', e => {
    if (e.target.id !== 'cn-paga') return;
    paga = e.target.value;
    h.el.querySelectorAll('[data-paga]').forEach(b => b.classList.toggle('on', b.dataset.paga === paga));
    decirCambio();
  });
  const dejar = v => cambiar(`Se lo dejaste en <b>${pesos(v)}</b>`, () => guardarCart(C.dejarEn(leerCart(), cid, v)));
  h.el.addEventListener('change', e => {
    if (e.target.id === 'cn-debe') { sinDeshacer(); ponerInfo(cid, { estado: e.target.checked ? 'pendiente' : 'pagada' }); pintar(); pintarCobro(); }
    if (e.target.id === 'cn-dejar' && e.target.value !== '') {
      dejar(Number(e.target.value));
      h.el.querySelector('.cn-grande b').textContent = pesos(C.totalDe(leerCart(), cid).total);
      decirCambio();
      // Se repinta un poco después: si lo que tocaste fue "Listo", rehacer los
      // botones en este momento se comía ese toque.
      setTimeout(() => { if (h.el.isConnected) pintarCobro(); }, 300);
    }
  });
  h.el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.metodo) { sinDeshacer(); ponerInfo(cid, { metodo: b.dataset.metodo }); pintar(); pintarCobro(); }
    else if (b.dataset.paga) { paga = paga === b.dataset.paga ? '' : b.dataset.paga; pintarCobro(); }
    else if (b.dataset.dejar) { dejar(Number(b.dataset.dejar)); pintarCobro(); }
    else if (b.dataset.desc !== undefined) { ponerDescuento(cid); pintarCobro(); }
    else if (b.dataset.normal !== undefined) { cambiar('De vuelta al precio normal', () => guardarCart(C.precioNormal(leerCart(), cid))); pintarCobro(); }
    else if (b.dataset.cerrar !== undefined) h.cerrar();
    else if (b.dataset.sig !== undefined) { h.cerrar(); siguienteCliente(); }
  });
}

function ponerDescuento(cid) {
  const conf = catalogo().descuento;
  const d = C.descuentoDe(leerCart(), cid, conf);
  cambiar(`Le descontaste ${d.pct}% por ${d.piezas} decants`, () => guardarCart(C.aplicarDescuento(leerCart(), cid, conf)));
}

// ── El cajón ─────────────────────────────────────────────────────────────────
const abierta = () => $('pos-drawer').classList.contains('open');
let enHistorial = false;

function abrirCanasta() {
  if (abierta()) return;
  $('pos-drawer').classList.add('open');
  $('pos-overlay').classList.add('open');
  document.body.classList.add('canasta-abierta');
  // "Atrás" en el teléfono cierra la ventanita o la canasta, no se sale de la página.
  try { history.pushState({ canasta: true }, ''); enHistorial = true; } catch { /* sin historial */ }
  pintar();
  const c = C.leerCatalogo();
  if (!c || Date.now() - c.t > VIGENCIA) bajarCatalogo().catch(() => {});
}
function cerrarCanasta({ desdeAtras = false } = {}) {
  if (!abierta()) return;
  $('pos-drawer').classList.remove('open');
  $('pos-overlay').classList.remove('open');
  document.body.classList.remove('canasta-abierta');
  const quitarPaso = enHistorial && !desdeAtras;
  enHistorial = false;
  if (quitarPaso) history.back();
}
window.addEventListener('popstate', () => {
  if (!$('pos-drawer') || !abierta()) return;
  if (cerrarDeArriba()) { history.pushState({ canasta: true }, ''); return; }
  cerrarCanasta({ desdeAtras: true });
});

const ACCIONES = {
  cerrar: () => cerrarCanasta(),
  deshacer,
  editar: b => editarRenglon(Number(b.dataset.i)),
  precio: editarPrecio,
  talla: b => cambiarTalla(Number(b.dataset.i), b.dataset.ml),
  pro: b => { const it = leerCart()[Number(b.dataset.i)]; if (it) cambiarTalla(Number(b.dataset.i), it.ml, !C.esPro(it)); },
  'otro-perfume': b => elegirPerfume({ idx: Number(b.dataset.i) }),
  agregar: b => elegirPerfume({ cid: Number(b.dataset.cid) }),
  mas: b => { const i = Number(b.dataset.i), c = leerCart(); guardarCart(C.cambiarCantidad(c, i, (Number(c[i]?.cant) || 1) + 1)); acomodar(); sinDeshacer(); pintar(); },
  menos: b => {
    const i = Number(b.dataset.i), c = leerCart(), it = c[i];
    if (!it) return;
    if ((Number(it.cant) || 1) > 1) { guardarCart(C.cambiarCantidad(c, i, it.cant - 1)); acomodar(); sinDeshacer(); pintar(); return; }
    cambiar(`Quitaste <b>${esc(C.nombreLimpio(it))}</b>`, () => guardarCart(C.quitar(c, i)));
  },
  cliente: b => editarCliente(Number(b.dataset.cid)),
  abrir: b => { const c = Number(b.dataset.cid); if (!abiertos.delete(c)) abiertos.add(c); pintar(); },
  seguir: b => { hacerActual(Number(b.dataset.cid)); abiertos.delete(Number(b.dataset.cid)); pintar(); $('pos-items').scrollTop = 0; },
  cobrar: b => cobrar(Number(b.dataset.cid)),
  descuento: b => ponerDescuento(Number(b.dataset.cid)),
  siguiente: siguienteCliente,
  vaciar: () => cambiar('Vaciaste la canasta', () => guardarCart([])),
  registrar: () => { window.location.href = './ventas.html?openS=1'; },
};

function montar() {
  if ($('pos-drawer')) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/canasta.css?v=1', import.meta.url).href;
  document.head.appendChild(css);

  const div = document.createElement('div');
  div.innerHTML = `
  <div class="pos-overlay" id="pos-overlay" data-acc="cerrar"></div>
  <aside class="pos-drawer canasta" id="pos-drawer" aria-label="Canasta">
    <header class="cn-cab"><div><h4><i class="bi bi-bag"></i> Canasta</h4><small id="cn-conteo"></small></div>
      <button type="button" class="cn-ico" id="cn-vaciar" data-acc="vaciar" title="Vaciar la canasta" aria-label="Vaciar la canasta"><i class="bi bi-trash3"></i></button>
      <button type="button" class="cn-ico" data-acc="cerrar" aria-label="Cerrar la canasta"><i class="bi bi-x-lg"></i></button></header>
    <div class="cn-lista" id="pos-items"></div>
    <div class="cn-aviso" id="cn-aviso" role="status" hidden><span></span><button type="button" data-acc="deshacer">Deshacer</button></div>
    <footer class="cn-pie"><div><small>Total de todos</small><b id="pos-total">$0</b></div>
      <button type="button" class="cn-btn lleno" id="cn-registrar" data-acc="registrar"><i class="bi bi-card-checklist"></i> Registrar ventas</button></footer>
  </aside>`;
  document.body.appendChild(div);
  div.addEventListener('click', e => {
    const b = e.target.closest('[data-acc]');
    if (b && !b.disabled) alTocar(b);
  });

  const topbar = document.querySelector('.topbar');
  if (topbar) {
    // Las acciones deben vivir en UN contenedor. Si la página dejó un botón suelto
    // (p. ej. "Ver tienda"), la canasta quedaba como tercer hijo y la barra se
    // partía en dos renglones en el teléfono.
    let actions = topbar.lastElementChild;
    if (!actions || actions === topbar.firstElementChild || actions.tagName !== 'DIV') {
      actions = document.createElement('div');
      actions.className = 'topbar-actions';
      [...topbar.children].slice(1).forEach(el => actions.appendChild(el));
      topbar.appendChild(actions);
    }
    const btn = document.createElement('button');
    btn.className = 'btn btn-outline btn-sm icon-btn-mobile';
    btn.innerHTML = '<i class="bi bi-cart3"></i> <span>Canasta</span> <span id="pos-badge" class="badge badge-gold" style="margin-left:6px;border-radius:99px;padding:2px 8px;">0</span>';
    btn.onclick = () => (abierta() ? cerrarCanasta() : abrirCanasta());
    actions.prepend(btn);
  }

  // Lo que usan las demás páginas (Perfumes y Ventas).
  window.togglePosCart = () => (abierta() ? cerrarCanasta() : abrirCanasta());
  window.addToPosCart = agregarACanasta;
  window.renderPosCart = pintar;
  window.resetPosCliente = reiniciarClientes;
  window.canasta = {
    pedirPrecioEspecial, elegirDelPaquete, siguienteCliente,
    clienteActual: () => ({ nombre: nombreCliente(nombres(), actual()), ...C.totalDe(leerCart(), actual()) }),
  };
  // "Atrás" puede revivir la página con la canasta de antes de guardar.
  window.addEventListener('pageshow', e => { if (e.persisted) pintar(); });
  // Otra pestaña del panel cambió la canasta: aquí también se ve.
  window.addEventListener('storage', e => { if (CLAVES.includes(e.key)) pintar(); });
  pintar();
}

export function iniciarCanasta() {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar);
  else montar();
}
