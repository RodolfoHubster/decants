/**
 * canasta.js — Reglas de la canasta del panel (sobre ruedas). Sin DOM.
 *
 * Todo lo que pasa mientras atiendes sin tener que borrar y volver a buscar:
 * "mejor de 5", "mejor el Khamrah", "uno de esos es para mi hermano", "¿en
 * cuánto me dejas los tres?". Cada función recibe la canasta y devuelve OTRA
 * (nunca cambia la que le das): así el panel puede deshacer.
 *
 * Un renglón: { id, nombre, marca, imagen, ml, precio, cant, cartClientId,
 *   addedAt, loteId?, reforzada?, paqueteItems?, costoCompleto?, precioLista? }
 *   `reforzada`  envase PRO. Los renglones viejos lo traen como "(Travel)" en el nombre.
 *   `precioLista` el precio normal, solo si le bajaste (o subiste) a mano.
 */
import { descuentoDelCarrito, cuentaParaDescuento } from './descuento-cantidad.js';

/** Tamaños que también van en envase PRO. */
export const TALLAS_PRO = ['5', '10'];
/** Lo que no es un tamaño: lo que quedó de una botella y la botella cerrada. */
export const ESPECIALES = ['Resto', 'Completo'];
export const PRO_EXTRA = 15;

const numero = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const piezas = it => Math.max(1, Math.round(numero(it && it.cant)) || 1);
const cliente = it => numero(it && it.cartClientId) || 1;
const lista = it => numero(it.precioLista != null ? it.precioLista : it.precio);

export const esEspecial = ml => ESPECIALES.includes(String(ml));
export const esPaquete = it => !!it && (it.tipo === 'paquete' || it.isPaquete === true || it.marca === 'Combos Fitoscents'
  || (Array.isArray(it.paqueteItems) && it.paqueteItems.length > 0));

/** ¿Va en envase PRO? Los renglones de antes solo lo decían en el nombre. */
export function esPro(it) {
  if (!it) return false;
  if (typeof it.reforzada === 'boolean') return it.reforzada;
  return /\(travel\)/i.test(it.nombre || '');
}

/** El nombre sin "(Travel)" ni la lista de perfumes del paquete. */
export function nombreLimpio(it) {
  return String((it && it.nombre) || '').replace(/\s*\(travel\)/i, '').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
}

/** "5 ml", "1 pieza", "Resto de botella", "Botella sellada". */
export function etiquetaMl(ml) {
  const t = String(ml ?? '');
  if (t === 'Resto') return 'Resto de botella';
  if (t === 'Completo') return 'Botella sellada';
  if (/ud/.test(t)) return '1 pieza';
  return `${t} ml`;
}

/** La talla de una venta ya guardada, para leerla: "5 ml", "Botella sellada", "Paquete 5". */
export function tallaTexto(t) {
  if (!t) return '—';
  if (esEspecial(t)) return etiquetaMl(t);
  return /^[\d.]+$/.test(String(t)) ? `${t} ml` : String(t);
}

// ── El catálogo ligero que la canasta trae consigo ──────────────────────────

const CLAVE_CATALOGO = 'fitoCatalogo';

/** El precio de la botella completa, si lo pusiste en "Todos mis perfumes" (y es uno solo). */
function precioSellada(p) {
  const v = Object.values((p.completo && p.completo.activo && p.completo.precios) || {}).map(numero).filter(n => n > 0);
  return v.length === 1 ? v[0] : undefined;
}

/** Solo lo que la canasta necesita: nombre, foto, precios y si queda. */
export function indiceCatalogo({ perfumes = [], paquetes = [], accesorios = [] } = {}) {
  const preciosDe = p => Object.fromEntries(Object.entries(p.precios || {})
    .filter(([, v]) => numero(v) > 0).map(([k, v]) => [String(k), numero(v)]));
  const visible = p => p && p.id && p.nombre && p.archivado !== true;
  const base = p => ({ id: p.id, nombre: p.nombre, marca: p.marca || '', imagen: p.imagen || '', precios: preciosDe(p), clicks: numero(p.clicks) });
  return [
    ...perfumes.filter(p => visible(p) && !p.isAccesorio).map(p => ({
      ...base(p), tipo: 'perfume', genero: p.genero || '', familia: p.familia || '',
      estado: p.estadoStock || 'normal', lote: p.loteActivo || null, sellada: precioSellada(p),
    })),
    ...paquetes.filter(p => visible(p) && p.activo !== false).map(p => ({
      ...base(p), tipo: 'paquete', marca: 'Combos Fitoscents',
      elegir: p.esSorpresa ? 1 : (p.esPersonalizable ? (numero(p.maxSeleccion) || 3) : 0),
      items: (p.items || []).map(i => ({ id: i.id, nombre: i.nombre })),
    })),
    ...accesorios.filter(p => visible(p) && p.activo !== false).map(p => {
      const b = base(p);
      return { ...b, tipo: 'accesorio', marca: 'Accesorios', precios: Object.keys(b.precios).length ? b.precios : { '1 ud': numero(p.precio) } };
    }),
  ];
}

/** Se guarda en el teléfono: la canasta funciona en cualquier página y con mala señal. */
export function guardarCatalogo(datos, almacen = globalThis.localStorage, ahora = Date.now()) {
  try { almacen.setItem(CLAVE_CATALOGO, JSON.stringify({ t: ahora, ...datos })); return true; } catch { return false; }
}

/** @returns {{t:number, lista:Array, proExtra:number, descuento:object|null}|null} */
export function leerCatalogo(almacen = globalThis.localStorage) {
  try {
    const d = JSON.parse(almacen.getItem(CLAVE_CATALOGO) || 'null');
    return d && Array.isArray(d.lista) ? d : null;
  } catch { return null; }
}

/** Los tamaños que se venden de un producto, de menor a mayor: [{ ml, precio }]. */
export function opcionesDe(prod) {
  return Object.entries((prod && prod.precios) || {})
    .map(([ml, precio]) => ({ ml: String(ml), precio: numero(precio) }))
    .filter(o => o.precio > 0 || /ud/.test(o.ml))
    .sort((a, b) => (parseFloat(a.ml) || 0) - (parseFloat(b.ml) || 0));
}

/** ¿Ese tamaño puede ir en envase PRO? */
export const admitePro = (prod, ml) => !!prod && prod.tipo !== 'accesorio' && TALLAS_PRO.includes(String(ml));

/** Lo que cuesta un tamaño (con el extra del PRO); null si no se vende. */
export function precioDe(prod, ml, pro = false, extra = PRO_EXTRA) {
  const o = opcionesDe(prod).find(x => x.ml === String(ml));
  if (!o) return null;
  return o.precio + (pro && admitePro(prod, ml) ? numero(extra) : 0);
}

// ── Cambiar la canasta ───────────────────────────────────────────────────────

const copiar = cart => (cart || []).map(i => ({ ...i }));

/** Dos renglones que son lo mismo se juntan (2 × en vez de dos veces 1 ×). */
function sonIguales(a, b) {
  const j = x => JSON.stringify(x || null);
  return a.id === b.id && String(a.ml) === String(b.ml) && cliente(a) === cliente(b)
    && numero(a.precio) === numero(b.precio) && lista(a) === lista(b)
    && esPro(a) === esPro(b) && (a.nombre || '') === (b.nombre || '') && !!a.porCantidad === !!b.porCantidad
    && j(a.paqueteItems) === j(b.paqueteItems) && j(a.costoCompleto) === j(b.costoCompleto);
}

export function fundir(cart) {
  const res = [];
  copiar(cart).forEach(it => {
    const ya = res.find(x => sonIguales(x, it));
    if (!ya) { res.push(it); return; }
    ya.cant = piezas(ya) + piezas(it);
    if (numero(it.addedAt) > numero(ya.addedAt)) ya.addedAt = it.addedAt;
  });
  return res;
}

/** Una hora que ningún renglón tenga: es parte de lo que identifica a cada uno. */
function horaLibre(cart, ahora) {
  const usadas = new Set(cart.map(i => i.addedAt));
  let t = ahora;
  while (usadas.has(t)) t++;
  return t;
}

const sinVacios = it => { Object.keys(it).forEach(k => { if (it[k] === undefined) delete it[k]; }); return it; };

/**
 * Cambia un renglón. Con `cuantas` menor a lo que lleva, solo esas piezas
 * cambian y las demás se quedan como estaban ("de los 3, uno que sea de 10").
 */
function editar(cart, idx, cambios, { cuantas = null, ahora = Date.now() } = {}) {
  const res = copiar(cart);
  const it = res[idx];
  if (!it) return res;
  const total = piezas(it);
  const n = cuantas == null ? total : Math.max(1, Math.min(total, Math.round(numero(cuantas)) || 1));
  const nueva = sinVacios({ ...it, ...cambios, cant: n });
  if (n < total) {
    it.cant = total - n;
    nueva.addedAt = horaLibre(res, ahora);
    res.splice(idx + 1, 0, nueva);
  } else {
    res[idx] = nueva;
  }
  return fundir(res);
}

/** Agrega una venta a la canasta; si es igual a una que ya está, le suma. */
export function agregar(cart, item, ahora = Date.now()) {
  const res = copiar(cart);
  return fundir([...res, sinVacios({ ...item, cant: piezas(item), addedAt: horaLibre(res, ahora) })]);
}

/** El renglón de un producto en un tamaño, listo para `agregar`. */
export function itemDe(prod, ml, { pro = false, cid = 1, extra = PRO_EXTRA, elegidos = null } = {}) {
  const conPro = pro && admitePro(prod, ml);
  const items = prod.tipo === 'paquete' ? (prod.elegir ? elegidos : null) : null;
  return sinVacios({
    id: prod.id,
    nombre: prod.nombre + (items && items.length ? ` [${items.map(i => i.nombre).join(', ')}]` : ''),
    marca: prod.marca || '', imagen: prod.imagen || '',
    ml: String(ml), precio: precioDe(prod, ml, conPro, extra) || 0, cant: 1,
    loteId: prod.lote || null, reforzada: conPro, cartClientId: cid,
    paqueteItems: items && items.length ? items : undefined,
  });
}

/** "Mejor de 5": otro tamaño (o PRO) del mismo perfume, con su precio de lista. */
export function cambiarTamano(cart, idx, { ml, pro = false }, prod, { extra = PRO_EXTRA, ...op } = {}) {
  const it = (cart || [])[idx];
  const precio = precioDe(prod, ml, pro, extra);
  if (!it || precio == null) return copiar(cart);
  return editar(cart, idx, {
    ml: String(ml), precio, reforzada: pro && admitePro(prod, ml),
    nombre: String(it.nombre || '').replace(/\s*\(travel\)/i, ''),
    loteId: it.loteId || prod.lote || null,
    precioLista: undefined, costoCompleto: undefined,
  }, op);
}

/** Lo que quedó de la botella o la botella cerrada: el precio lo pones tú. */
export function ponerEspecial(cart, idx, { ml, precio, costo = null }, op = {}) {
  const it = (cart || [])[idx];
  if (!it || !esEspecial(ml)) return copiar(cart);
  return editar(cart, idx, {
    ml, precio: numero(precio), reforzada: false, nombre: nombreLimpio(it),
    costoCompleto: ml === 'Completo' && costo != null && costo !== '' ? numero(costo) : undefined,
    loteId: ml === 'Completo' ? undefined : it.loteId,
    precioLista: undefined, porCantidad: undefined,
    // Resto solo hay uno por botella: de varias piezas, una es el resto.
  }, ml === 'Resto' ? { ...op, cuantas: 1 } : op);
}

/** ¿Ya vendiste en esta canasta lo que queda de esa botella? */
export const restoRepetido = (cart, item) => String(item && item.ml) === 'Resto'
  && (cart || []).some(i => i.id === item.id && String(i.ml) === 'Resto' && (i.loteId || null) === (item.loteId || null));

/** El tamaño que le toca al cambiar de perfume: el mismo o, si no lo hay, el más parecido. */
export function tamanoParecido(prod, ml) {
  const ops = opcionesDe(prod);
  if (!ops.length) return null;
  const igual = ops.find(o => o.ml === String(ml));
  if (igual) return { ...igual, exacto: true };
  const n = parseFloat(ml) || 5;
  const cerca = [...ops].sort((a, b) => Math.abs((parseFloat(a.ml) || 0) - n) - Math.abs((parseFloat(b.ml) || 0) - n))[0];
  return { ...cerca, exacto: false };
}

/**
 * "Mejor el Khamrah": otro perfume en el mismo tamaño, para el mismo cliente.
 * Si era resto o botella sellada, con `especial: { precio, costo }` lo sigue
 * siendo; sin él pasa al decant más parecido.
 */
export function cambiarPerfume(cart, idx, prod, { extra = PRO_EXTRA, elegidos = null, especial = null, ...op } = {}) {
  const it = (cart || [])[idx];
  if (it && especial && esEspecial(it.ml) && prod.tipo === 'perfume') {
    const { precio, costo } = especial;
    const sellada = it.ml === 'Completo';
    return editar(cart, idx, {
      id: prod.id, nombre: prod.nombre, marca: prod.marca || '', imagen: prod.imagen || '', precio: numero(precio),
      costoCompleto: sellada && costo != null && costo !== '' ? numero(costo) : undefined,
      loteId: sellada ? undefined : prod.lote || null, precioLista: undefined, porCantidad: undefined,
    }, op);
  }
  const talla = tamanoParecido(prod, it && it.ml);
  if (!it || !talla) return copiar(cart);
  const nuevo = itemDe(prod, talla.ml, { pro: esPro(it), extra, elegidos, cid: cliente(it) });
  return editar(cart, idx, {
    paqueteItems: undefined, isPaquete: undefined, isReforzada: undefined,
    costoCompleto: undefined, precioLista: undefined, ...nuevo,
  }, op);
}

/** Precio a mano de una pieza. Se acuerda del normal para poder regresarlo. */
export function cambiarPrecio(cart, idx, precio, op = {}) {
  const it = (cart || [])[idx];
  if (!it) return copiar(cart);
  const p = Math.max(0, Math.round(numero(precio)));
  const normal = lista(it);
  // `porCantidad: false` = lo pusiste en normal a propósito: el descuento no lo vuelve a tocar.
  return editar(cart, idx, {
    precio: p, precioLista: p === normal ? undefined : normal,
    porCantidad: p === normal && it.porCantidad ? false : undefined,
  }, op);
}

/** Cantidad; en 0 se quita. */
export function cambiarCantidad(cart, idx, cant) {
  const n = Math.round(numero(cant));
  if (n < 1) return quitar(cart, idx);
  return copiar(cart).map((it, i) => (i === idx ? { ...it, cant: n } : it));
}

export const quitar = (cart, idx) => copiar(cart).filter((_, i) => i !== idx);
export const quitarCliente = (cart, cid) => copiar(cart).filter(i => cliente(i) !== numero(cid));

/** "Ese es de mi hermano": el renglón (o unas piezas) pasa a otro cliente. */
export const moverACliente = (cart, idx, cid, op = {}) => editar(cart, idx, { cartClientId: numero(cid) }, op);

/** Eran la misma persona: todo lo de un cliente pasa a otro. */
export const juntarClientes = (cart, de, a) => fundir(copiar(cart)
  .map(i => (cliente(i) === numero(de) ? { ...i, cartClientId: numero(a) } : i)));

// ── Cobrar ───────────────────────────────────────────────────────────────────

/** Lo que va a pagar un cliente y lo que costaba a precio normal. */
export function totalDe(cart, cid) {
  const mios = (cart || []).filter(i => cliente(i) === numero(cid));
  const suma = f => mios.reduce((s, i) => s + f(i) * piezas(i), 0);
  return { total: suma(i => numero(i.precio)), normal: suma(lista), piezas: mios.reduce((s, i) => s + piezas(i), 0) };
}

/**
 * Reparte un total entre los renglones que cumplen `cuales`, en pesos enteros
 * y en proporción a su precio normal. La suma da exacto: si el peso que sobra
 * no cabe en un renglón de varias piezas, una de ellas se separa.
 */
function repartir(cart, cuales, total, ahora, porCantidad = false) {
  const res = copiar(cart);
  const mios = res.filter(cuales);
  mios.forEach(i => { if (porCantidad) i.porCantidad = true; else delete i.porCantidad; });
  const suma = mios.reduce((s, i) => s + lista(i) * piezas(i), 0);
  const meta = Math.max(0, Math.round(numero(total)));
  if (!mios.length || !(suma > 0)) return res;
  const poner = (it, precio) => {
    const normal = lista(it);
    it.precio = precio;
    if (precio === normal) delete it.precioLista; else it.precioLista = normal;
  };
  const nuevos = new Map(mios.map(i => [i, Math.floor(lista(i) * meta / suma)]));
  let sobra = meta - mios.reduce((s, i) => s + nuevos.get(i) * piezas(i), 0);
  let partir = null;
  [...mios].sort((a, b) => piezas(b) - piezas(a)).forEach(i => {
    if (sobra >= piezas(i)) { nuevos.set(i, nuevos.get(i) + 1); sobra -= piezas(i); } else if (!partir) partir = i;
  });
  if (sobra > 0) partir = mios.filter(i => piezas(i) > sobra).pop() || partir;
  mios.forEach(i => {
    const p = nuevos.get(i);
    if (sobra > 0 && i === partir) {
      const otra = { ...i, cant: sobra, addedAt: horaLibre(res, ahora) };
      poner(otra, p + 1);
      i.cant = piezas(i) - sobra;
      res.splice(res.indexOf(i) + 1, 0, otra);
    }
    poner(i, p);
  });
  return res;
}

/** "Déjamelos en $250": baja cada renglón en proporción para llegar a ese total. */
export const dejarEn = (cart, cid, total, ahora = Date.now()) =>
  fundir(repartir(cart, i => cliente(i) === numero(cid), total, ahora));

/** "Dame 400 y se arma": un renglón (todas sus piezas) queda en ese total. */
export const dejarRenglonEn = (cart, idx, total, ahora = Date.now()) =>
  fundir(repartir(cart, (_, i) => i === idx, total, ahora));

/** De vuelta a los precios normales. */
export const precioNormal = (cart, cid) => fundir(copiar(cart).map(i => {
  if (cliente(i) !== numero(cid)) return i;
  const { precioLista, porCantidad, ...resto } = i;
  return { ...resto, precio: precioLista ?? resto.precio };
}));

/** Un renglón de aquí como lo entiende descuento-cantidad.js, a precio normal. */
const comoTienda = i => ({ size: i.ml, price: lista(i), qty: piezas(i), esPaquete: esPaquete(i), marca: i.marca });

/** Un precio que pusiste a mano ya es un trato: cuenta como pieza, pero el descuento no lo mueve. */
const aMano = i => i.porCantidad === false || (i.precioLista != null && i.porCantidad !== true);
const leToca = cid => i => cliente(i) === numero(cid) && !aMano(i) && cuentaParaDescuento(comoTienda(i));

/**
 * El descuento por cantidad de la tienda para un cliente de la canasta.
 * `falta` es lo que aún no le has descontado (0 si ya está puesto).
 */
export function descuentoDe(cart, cid, config) {
  const mios = (cart || []).filter(i => cliente(i) === numero(cid));
  const d = descuentoDelCarrito(mios.map(comoTienda), config);
  const van = mios.filter(leToca(cid));
  const base = van.reduce((t, i) => t + lista(i) * piezas(i), 0);
  const ya = van.reduce((t, i) => t + (lista(i) - numero(i.precio)) * piezas(i), 0);
  const monto = Math.round(base * d.pct / 100);
  return { ...d, base, monto, falta: Math.max(0, monto - ya) };
}

/** Le pone al cliente el descuento por cantidad que le toca (solo a los decants). */
export function aplicarDescuento(cart, cid, config, ahora = Date.now()) {
  const limpio = fundir(copiar(cart).map(i => {
    if (cliente(i) !== numero(cid) || i.porCantidad !== true) return i;
    const { precioLista, porCantidad, ...resto } = i;
    return { ...resto, precio: precioLista ?? resto.precio };
  }));
  const { base, monto } = descuentoDe(limpio, cid, config);
  return monto ? fundir(repartir(limpio, leToca(cid), base - monto, ahora, true)) : limpio;
}

/** ¿A este cliente ya le pusiste el descuento por cantidad? */
export const conDescuento = (cart, cid) => (cart || []).some(i => cliente(i) === numero(cid) && i.porCantidad === true);

/**
 * Después de cambiar la canasta: si ya le habías puesto el descuento por
 * cantidad, lo recalcula con lo que lleva ahora (3 decants a 5 % y quita dos:
 * vuelve al precio normal; llega a 5: pasa a 7 %).
 */
export const ajustarDescuento = (cart, cid, config, ahora = Date.now()) =>
  (conDescuento(cart, cid) ? aplicarDescuento(cart, cid, config, ahora) : copiar(cart));

/** Los billetes con los que es probable que pague: "Exacto", $300, $500… */
export function billetes(total) {
  const t = Math.round(numero(total));
  if (t <= 0) return [];
  const arriba = [50, 100, 200, 500, 1000].map(b => Math.ceil(t / b) * b).filter(b => b > t);
  return [...new Set(arriba)].sort((a, b) => a - b).slice(0, 4);
}

/** Totales cerrados un poquito abajo, para cuando piden "¿en cuánto me los dejas?": 440 → 430, 400. */
export function redondeos(total) {
  const t = Math.round(numero(total));
  const paso = t >= 200 ? 50 : 10;
  const base = Math.floor((t - 1) / paso) * paso;
  const abajo = [Math.floor((t - 1) / 10) * 10, base, base - paso, base - 2 * paso].filter(v => v > 0 && v >= t * 0.8);
  return [...new Set(abajo)].sort((a, b) => b - a).slice(0, 3);
}

/**
 * Qué ofrecer al cambiar un perfume, sin buscar: primero los parecidos (mismo
 * género y familia), luego lo que más se ve en la tienda. Nada agotado ni sin
 * ese tamaño, y nunca el mismo.
 */
export function sugeridos(prods, item, { parecidos = 6, populares = 6 } = {}) {
  const yo = (prods || []).find(p => p.id === (item && item.id));
  const ml = String((item && item.ml) || '5');
  const vale = (prods || []).filter(p => p.tipo === 'perfume' && p.id !== (item && item.id) && p.estado !== 'agotado'
    && (esEspecial(ml) || p.precios[ml] > 0)).sort((a, b) => b.clicks - a.clicks);
  const deMiTipo = yo && yo.familia
    ? vale.filter(p => p.familia === yo.familia && (p.genero === yo.genero || p.genero === 'Unisex' || yo.genero === 'Unisex')).slice(0, parecidos)
    : [];
  const ids = new Set(deMiTipo.map(p => p.id));
  return { parecidos: deMiTipo, populares: vale.filter(p => !ids.has(p.id)).slice(0, populares) };
}
