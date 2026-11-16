/**
 * lotes.js — Resolución de a qué botella (lote) pertenece una venta.
 *
 * Módulo puro y sin dependencias: se importa tanto desde el código de la app
 * como desde los tests, para que las pruebas validen la lógica real.
 */

/**
 * Devuelve el id del lote al que corresponde una venta.
 *
 * Las ventas históricas se guardaron con `loteId` vacío o con ids que ya no
 * existen (lotes borrados o reemplazados), así que un match estricto las dejaba
 * fuera de todos los lotes y los ml vendidos salían por debajo de la realidad.
 *
 * @param {Array<{id:string}>} lotes  Lotes actuales del perfume, en orden.
 * @param {string|undefined|null} loteId  `loteId` guardado en la venta.
 * @returns {string|null} Id del lote correspondiente, o null si no hay lotes.
 */
export function resolveLoteId(lotes, loteId) {
  if (!Array.isArray(lotes) || lotes.length === 0) return null;
  if (lotes.length === 1) return lotes[0].id;
  const match = lotes.find(l => l && l.id === loteId);
  return match ? match.id : lotes[0].id;
}

/**
 * Filtra las ventas que pertenecen a un lote concreto.
 *
 * @param {Array<object>} ventas  Historial de ventas del perfume.
 * @param {Array<{id:string}>} lotes  Lotes actuales del perfume, en orden.
 * @param {string} loteId  Lote cuyo historial se quiere obtener.
 * @returns {Array<object>}
 */
export function ventasDeLote(ventas, lotes, loteId) {
  if (!Array.isArray(ventas)) return [];
  return ventas.filter(v => resolveLoteId(lotes, v.loteId) === loteId);
}

/**
 * Detecta si una venta corresponde al "Resto de botella".
 *
 * La talla se guardó de formas distintas según la pantalla que la escribió
 * ("Resto", "resto", "Resto ml"), por eso la comparación es flexible.
 *
 * @param {string} talla
 * @returns {boolean}
 */
export function esResto(talla) {
  return (talla || '').trim().toLowerCase().startsWith('resto');
}

/**
 * Cambios a guardar en un perfume cuando se compra una botella nueva para
 * decantar (restock). La nueva botella pasa a ser la activa y el perfume deja
 * de estar agotado.
 *
 * Si el perfume es de antes de que existieran los lotes (costoBotella suelto),
 * esa botella vieja se conserva como primer lote: si no, su historial de
 * ventas se quedaría sin costo y la rentabilidad saldría inflada.
 */
export function agregarBotella(perfume, { costo, tamano, fecha = Date.now() } = {}) {
  const p = perfume || {};
  const lotes = Array.isArray(p.lotes) ? p.lotes.map(l => ({ ...l })) : [];
  if (!lotes.length && (p.costoBotella || p.tamanoBotella)) {
    lotes.push({
      id: 'lote-' + (Number(p.creadoEn) || fecha - 1),
      fecha: Number(p.creadoEn) || fecha - 1,
      costo: Number(p.costoBotella) || 0,
      tamano: Number(p.tamanoBotella) || 0
    });
  }
  let id = 'lote-' + fecha;
  while (lotes.some(l => l.id === id)) id += 'b';
  lotes.push({ id, fecha, costo: Number(costo) || 0, tamano: Number(tamano) || 0 });
  return { lotes, loteActivo: id, estadoStock: 'normal' };
}

// Fecha de compra de una botella en ms: se guardó como número o como 'AAAA-MM-DD'.
function fechaDeLote(l) {
  const f = l && l.fecha;
  if (typeof f === 'number') return f;
  const partes = String(f || '').split('-');
  if (partes.length === 3) return new Date(+partes[0], +partes[1] - 1, +partes[2]).getTime();
  const t = new Date(f).getTime();
  return Number.isNaN(t) ? 0 : t;
}

const inicioDelDia = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * De qué botella sale una venta nueva.
 *
 * Manda la botella que el dueño marcó como activa (el círculo en Perfumes):
 * si la venta es del día en que se compró esa botella o después, sale de
 * ella, aunque haya botellas más nuevas guardadas. Antes ganaba siempre la
 * botella más nueva por fecha, y registrar una botella de reserva movía todas
 * las ventas a esa.
 *
 * Una venta con fecha anterior a la botella activa (un día viejo que se
 * registra tarde) sale de la botella que había en ese momento: la más nueva
 * comprada hasta ese día.
 *
 * @param {{lotes?:Array, loteActivo?:string}} p
 * @param {number|null} fechaVenta  ms; sin fecha = hoy.
 * @returns {string} id de la botella.
 */
export function loteParaVenta(p, fechaVenta) {
  if (!p) return 'lote-1';
  const lotes = Array.isArray(p.lotes) ? p.lotes.filter(Boolean) : [];
  if (!lotes.length) return p.loteActivo || 'lote-1';
  const activa = lotes.find(l => l.id === p.loteActivo);
  const venta = Number(fechaVenta);
  if (!fechaVenta || Number.isNaN(venta)) return (activa || lotes[lotes.length - 1]).id;
  if (activa && venta >= inicioDelDia(fechaDeLote(activa))) return activa.id;
  const ordenados = [...lotes].sort((a, b) => fechaDeLote(a) - fechaDeLote(b));
  let mejor = ordenados[0];
  ordenados.forEach(l => { if (inicioDelDia(fechaDeLote(l)) <= venta) mejor = l; });
  return mejor.id;
}

// ── Ventas anotadas en una botella vieja ──────────────────────────────────

// Lo que no sale de ninguna botella abierta (botella sellada, "otro").
const TALLAS_SIN_BOTELLA = ['completo', 'otro'];

/** Posición de cada botella de la más vieja a la más nueva (por fecha; empate: como están guardadas). */
function ordenDeCompra(lotes) {
  const orden = new Map();
  lotes.map((l, i) => ({ l, i }))
    .sort((a, b) => fechaDeLote(a.l) - fechaDeLote(b.l) || a.i - b.i)
    .forEach((x, k) => orden.set(x.l.id, k));
  return orden;
}

/**
 * Ventas que quedaron en una botella anterior a la que estabas usando.
 *
 * Pasa cuando abres una botella nueva y la registras días o semanas después:
 * mientras tanto todo se anotó en la vieja, la nueva aparece sin usar y la
 * vieja "se pasa" de lo que tenía. Desde el día de la botella en uso (la
 * activa) en adelante, lo que esté en una botella más vieja se pasa a ella.
 *
 * No se mueven los "Resto de botella" (son justo lo último de la vieja) ni lo
 * que no sale de una botella abierta (botella sellada).
 *
 * @param {{id:string, lotes?:Array, loteActivo?:string}} p
 * @param {Array<object>} ventas  Con `creadoEn` en ms.
 * @returns {Array<{ventaId:string, item:number|null, de:string, a:string, fecha:number}>}
 *   `item` es la posición en `paqueteItems` (null si es una venta suelta).
 */
export function ventasEnBotellaVieja(p, ventas) {
  const lotes = Array.isArray(p && p.lotes) ? p.lotes.filter(Boolean) : [];
  if (lotes.length < 2) return [];
  const activa = lotes.find(l => l.id === p.loteActivo) || lotes[lotes.length - 1];
  const desde = inicioDelDia(fechaDeLote(activa));
  const orden = ordenDeCompra(lotes);
  const movimientos = [];
  const revisar = (v, loteId, item) => {
    const fecha = Number(v.creadoEn) || 0;
    if (!fecha || fecha < desde) return;
    const de = resolveLoteId(lotes, loteId);
    if (de && de !== activa.id && orden.get(de) < orden.get(activa.id)) {
      movimientos.push({ ventaId: v.id, item, de, a: activa.id, fecha });
    }
  };
  (ventas || []).forEach(v => {
    if (!v || v.estado === 'cancelada') return;
    if (Array.isArray(v.paqueteItems) && v.paqueteItems.length) {
      v.paqueteItems.forEach((it, i) => { if (it && it.id === p.id) revisar(v, it.loteId, i); });
      return;
    }
    if (v.perfumeId !== p.id) return;
    const t = String(v.talla || '').trim().toLowerCase();
    if (esResto(t) || TALLAS_SIN_BOTELLA.includes(t)) return;
    revisar(v, v.loteId, null);
  });
  return movimientos;
}

/**
 * Aplica los movimientos: devuelve las ventas ya corregidas (copias de las que
 * cambian; las demás, las mismas) y lo que hay que guardar de cada una. De un
 * paquete se guarda la lista completa de perfumes (Firestore no deja cambiar
 * un solo elemento de una lista).
 * @returns {{ventas:Array<object>, cambios:Map<string, object>}}
 */
export function aplicarMovimientos(ventas, movimientos) {
  const porVenta = new Map();
  (movimientos || []).forEach(m => {
    if (!porVenta.has(m.ventaId)) porVenta.set(m.ventaId, []);
    porVenta.get(m.ventaId).push(m);
  });
  const cambios = new Map();
  const corregidas = (ventas || []).map(v => {
    const ms = v && porVenta.get(v.id);
    if (!ms) return v;
    const copia = { ...v };
    const items = Array.isArray(v.paqueteItems) ? v.paqueteItems.map(it => ({ ...it })) : null;
    let tocaItems = false;
    ms.forEach(m => {
      if (m.item === null || m.item === undefined) copia.loteId = m.a;
      else if (items && items[m.item]) { items[m.item].loteId = m.a; tocaItems = true; }
    });
    const guardar = {};
    if (copia.loteId !== v.loteId) guardar.loteId = copia.loteId;
    if (tocaItems) { copia.paqueteItems = items; guardar.paqueteItems = items; }
    if (Object.keys(guardar).length) cambios.set(v.id, guardar);
    return copia;
  });
  return { ventas: corregidas, cambios };
}

/**
 * Al agregar una botella en el editor de Perfumes: hay botella llena, así que
 * el perfume vuelve a estar disponible. Si estaba agotado (la de antes ya se
 * acabó) o no había botella en uso, la nueva pasa a ser la que se usa; si no,
 * queda de reserva y la actual sigue mandando.
 * @returns {{estado:'normal', usarNueva:boolean}}
 */
export function alAgregarBotella({ estado = 'normal', activa = null } = {}) {
  return { estado: 'normal', usarNueva: !activa || estado === 'agotado' };
}
