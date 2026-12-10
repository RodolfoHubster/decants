/**
 * analisis-botellas.js — "Revisar botellas" a fondo: recorre todas las ventas
 * de un perfume en orden de fecha, como si fuera vaciando las botellas de
 * verdad, y dice qué venta va en qué botella. Sin DOM.
 *
 * Revisa, en este orden:
 *  1. Fecha imposible: una venta no puede salir de una botella que compraste
 *     después de esa venta → pasa a la que tenías ese día.
 *  2. Botella vieja: si ya usabas una botella más nueva, lo que siguió anotado
 *     en una anterior pasa a la que estaba en uso (con 2, 3 o más botellas).
 *     Una botella "empieza" en su fecha si es la activa o anterior a ella;
 *     una de reserva (posterior a la activa), con su primera venta.
 *  3. Capacidad: una botella no da más de sus ml (con una pequeña tolerancia)
 *     ni sigue después de venderle el "Resto". Lo que se pasa va a la
 *     siguiente; si esa siguiente tiene fecha posterior, se propone moverle la
 *     fecha al día en que de verdad empezó. Si no hay siguiente, es un aviso
 *     ("te falta registrar una botella"), no se mueve nada.
 *
 * Los "Resto de botella" no se mueven (son lo último de su botella); las
 * ventas sin fecha tampoco. La botella sellada ("Completo") no cuenta.
 */
import { resolveLoteId, esResto } from './lotes.js';
import { mlDeTalla, lotesDe } from './rentabilidad.js';

const inicioDelDia = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Fecha de compra en ms (se guardó como número o como 'AAAA-MM-DD'). */
export function fechaDeBotella(l) {
  const f = l && l.fecha;
  if (typeof f === 'number') return f;
  const partes = String(f || '').split('-');
  if (partes.length === 3) return new Date(+partes[0], +partes[1] - 1, +partes[2]).getTime();
  const t = new Date(f).getTime();
  return Number.isNaN(t) ? 0 : t;
}

const tamanoDe = l => parseFloat(l && l.tamano) || 100;
/** Lo que se tolera de más en una botella antes de decir que "se pasó". */
export const tolerancia = tamano => Math.max(3, tamano * 0.03);

/**
 * Cada salida de líquido del perfume, de la más vieja a la más nueva.
 * @returns {Array<{ventaId:string, item:number|null, fecha:number, ml:number, resto:boolean, lote:string}>}
 */
export function salidasDePerfume(p, ventas) {
  const lotes = lotesDe(p);
  const out = [];
  (ventas || []).forEach(v => {
    if (!v || v.estado === 'cancelada') return;
    const fecha = Number(v.creadoEn) || 0;
    const cant = +v.cantidad || 1;
    if (Array.isArray(v.paqueteItems) && v.paqueteItems.length) {
      const ml = mlDeTalla(v.talla) * cant;
      v.paqueteItems.forEach((it, i) => {
        if (it && it.id === p.id) out.push({ ventaId: v.id, item: i, fecha, ml, resto: false, lote: resolveLoteId(lotes, it.loteId) });
      });
      return;
    }
    if (v.perfumeId !== p.id) return;
    const t = String(v.talla || '').trim().toLowerCase();
    if (t === 'completo' || t === 'otro') return;
    const resto = esResto(t);
    out.push({ ventaId: v.id, item: null, fecha, ml: resto ? 0 : mlDeTalla(t) * cant, resto, lote: resolveLoteId(lotes, v.loteId) });
  });
  return out.sort((a, b) => a.fecha - b.fecha);
}

/**
 * El análisis de un perfume.
 * @returns {null|{
 *   movimientos: Array<{ventaId, item, de, a, fecha, ml, motivo:'fecha'|'vieja'|'capacidad'}>,
 *   fechas: Array<{loteId, de:number, a:number}>,
 *   activa: null|{de:string, a:string},
 *   botellas: Array<{id, n, fecha, tamano, antes, despues, ventas, primera, ultima, pasada, cerrada}>,
 *   avisos: Array<{tipo:'faltaBotella', ml:number, desde:number, hasta:number}>,
 * }}
 */
export function analizarBotellas(p, ventas) {
  const lotes = lotesDe(p).filter(Boolean);
  if (!lotes.length) return null;
  const orden = lotes.map((l, i) => ({ l, i }))
    .sort((a, b) => fechaDeBotella(a.l) - fechaDeBotella(b.l) || a.i - b.i)
    .map(x => x.l);
  const pos = new Map(orden.map((l, k) => [l.id, k]));
  const compra = orden.map(l => inicioDelDia(fechaDeBotella(l)));
  const tam = orden.map(tamanoDe);
  const activa = pos.has(p.loteActivo) ? pos.get(p.loteActivo) : orden.length - 1;
  const salidas = salidasDePerfume(p, ventas);
  const asig = salidas.map(s => (pos.has(s.lote) ? pos.get(s.lote) : 0));
  const motivo = salidas.map(() => null);
  const dia = s => inicioDelDia(s.fecha);
  const movible = s => s.fecha > 0 && !s.resto;

  // 1) Fecha imposible: a la botella más nueva comprada hasta ese día (más vieja que la anotada).
  salidas.forEach((s, i) => {
    if (!movible(s) || compra[asig[i]] <= dia(s)) return;
    let k = -1;
    for (let j = 0; j < asig[i]; j++) if (compra[j] <= dia(s)) k = j;
    if (k >= 0) { asig[i] = k; motivo[i] = 'fecha'; }
  });

  // 2) Botella vieja: cuándo empezó cada botella.
  const inicioUso = orden.map((_, k) => {
    if (k <= activa) return compra[k];
    const primera = salidas.findIndex((s, i) => asig[i] === k && s.fecha > 0);
    return primera >= 0 ? dia(salidas[primera]) : Infinity;
  });
  salidas.forEach((s, i) => {
    if (!movible(s)) return;
    let k = asig[i];
    for (let j = orden.length - 1; j > asig[i]; j--) {
      if (inicioUso[j] <= dia(s)) { k = j; break; }
    }
    if (k !== asig[i]) { asig[i] = k; motivo[i] = motivo[i] || 'vieja'; }
  });

  // 3) Capacidad y "Resto": se recorre en orden y se va llenando cada botella.
  const usado = orden.map(() => 0);
  const cerrada = orden.map(() => false);
  const nuevaFecha = new Map();
  let falta = null;
  salidas.forEach((s, i) => {
    let k = asig[i];
    if (s.resto) { cerrada[k] = true; return; }
    if (movible(s)) {
      const cabe = j => !cerrada[j] && usado[j] + s.ml <= tam[j] + tolerancia(tam[j]);
      if (!cabe(k)) {
        let j = k + 1;
        while (j < orden.length && !cabe(j)) j++;
        if (j < orden.length) {
          k = j;
          motivo[i] = motivo[i] || 'capacidad';
          if (compra[j] > dia(s)) {
            const antes = nuevaFecha.get(j);
            nuevaFecha.set(j, antes === undefined ? dia(s) : Math.min(antes, dia(s)));
          }
        } else {
          falta = falta || { tipo: 'faltaBotella', ml: 0, desde: s.fecha, hasta: s.fecha };
          falta.ml += s.ml;
          falta.hasta = s.fecha;
        }
      }
    }
    asig[i] = k;
    usado[k] += s.ml;
  });

  const movimientos = [];
  salidas.forEach((s, i) => {
    if (orden[asig[i]].id !== s.lote) {
      movimientos.push({ ventaId: s.ventaId, item: s.item, de: s.lote, a: orden[asig[i]].id, fecha: s.fecha, ml: s.ml, motivo: motivo[i] || 'vieja' });
    }
  });
  const fechas = [...nuevaFecha].map(([k, a]) => ({ loteId: orden[k].id, de: compra[k], a }));

  // Si lo último que se vendió quedó en una botella más nueva que la activa, esa es la que usas.
  let activaNueva = null;
  const ultimas = salidas.map((s, i) => ({ s, k: asig[i] })).filter(x => x.s.fecha > 0 && !x.s.resto);
  if (ultimas.length) {
    const k = ultimas[ultimas.length - 1].k;
    if (k > activa) activaNueva = { de: orden[activa].id, a: orden[k].id };
  }

  const botellas = lotes.map((l, n) => {
    const k = pos.get(l.id);
    const mias = salidas.map((s, i) => ({ s, k: asig[i] })).filter(x => x.k === k);
    const antes = salidas.filter(s => s.lote === l.id).reduce((t, s) => t + s.ml, 0);
    const despues = mias.reduce((t, x) => t + x.s.ml, 0);
    const fechasVenta = mias.map(x => x.s.fecha).filter(Boolean);
    return {
      id: l.id, n: n + 1, fecha: compra[k], tamano: tam[k], antes, despues,
      ventas: mias.filter(x => !x.s.resto).length,
      primera: fechasVenta.length ? Math.min(...fechasVenta) : null,
      ultima: fechasVenta.length ? Math.max(...fechasVenta) : null,
      pasada: despues > tam[k] + tolerancia(tam[k]),
      cerrada: cerrada[k],
    };
  });

  return { movimientos, fechas, activa: activaNueva, botellas, avisos: falta ? [falta] : [] };
}

/** ¿Hay algo que mostrar? */
export const hayHallazgos = a => !!a && (a.movimientos.length > 0 || a.fechas.length > 0 || !!a.activa || a.avisos.length > 0);

/** Las botellas con sus fechas corregidas (para guardar `lotes`). */
export function lotesConFechas(lotes, fechas) {
  const nuevas = new Map((fechas || []).map(f => [f.loteId, f.a]));
  return (lotes || []).map(l => (nuevas.has(l.id) ? { ...l, fecha: nuevas.get(l.id) } : l));
}
