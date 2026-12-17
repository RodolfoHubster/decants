/**
 * costo-paquetes.js — Cuánto te cuesta un paquete y cuánto le ganas. Sin DOM.
 *
 * El costo de cada perfume sale del promedio de lo que te costaron sus
 * botellas (costo ÷ ml). Para que un dato raro no engañe:
 *   · una botella que se sale de las demás del mismo perfume (menos de la
 *     mitad o más de 1.6 veces la mediana) no entra al promedio;
 *   · si el perfume sale demasiado barato para lo que cobras (tu 10 ml cuesta
 *     más de 6 veces el líquido, cuando lo normal en tu tienda es ~3), ese
 *     costo es dudoso y se usa el típico de tu tienda para ese precio.
 * Así la ganancia que se muestra nunca sale inflada por un dato mal capturado.
 *
 * Insumos (frasco, etiqueta, bolsa) de config/costosOperativos, igual que en
 * rentabilidad.js: cada decant lleva frasco y etiqueta, el paquete una bolsa.
 */
import { lotesDe } from './rentabilidad.js';

export const TALLAS_PAQUETE = ['3', '5', '10'];
const RELACION_MAX = 6;      // precio de 10 ml ÷ costo de 10 ml de líquido
const RELACION_BASE = 3;     // si la tienda no tiene datos suficientes

const mediana = a => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  if (!n) return 0;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

/** Costo por ml de cada botella del perfume (solo las que tienen costo y tamaño). */
export function costosPorMl(p) {
  return lotesDe(p)
    .filter(l => +l.costo > 0 && +l.tamano > 0)
    .map(l => +l.costo / +l.tamano);
}

/** Promedio de las botellas, sin las que se salen de las demás del mismo perfume. */
export function costoMlBotellas(p) {
  const v = costosPorMl(p);
  if (!v.length) return { cpm: 0, ignoradas: 0 };
  const m = mediana(v);
  const buenas = v.filter(x => x >= m * 0.5 && x <= m * 1.6);
  return { cpm: buenas.reduce((s, x) => s + x, 0) / buenas.length, ignoradas: v.length - buenas.length };
}

const precioDiez = p => +((p && p.precios) || {})[10] || 0;

/**
 * Cuántas veces cobras el líquido, lo normal en tu tienda (la mediana): con ella
 * se estima el costo de un perfume cuyo dato no es confiable.
 */
export function relacionTipica(perfumes) {
  const r = (perfumes || []).map(p => {
    const { cpm } = costoMlBotellas(p);
    const p10 = precioDiez(p);
    return cpm > 0 && p10 > 0 ? p10 / (10 * cpm) : 0;
  }).filter(x => x > 0 && x <= RELACION_MAX);
  return r.length >= 5 ? mediana(r) : RELACION_BASE;
}

/**
 * El costo por ml que se usa para el perfume.
 * @returns {{cpm:number, fuente:'botellas'|'estimado'|'sin dato', motivo:string}}
 */
export function costoMlConfiable(p, relacion = RELACION_BASE) {
  const { cpm, ignoradas } = costoMlBotellas(p);
  const p10 = precioDiez(p);
  const estimado = p10 > 0 ? p10 / (10 * relacion) : 0;
  if (!cpm) {
    return estimado
      ? { cpm: estimado, fuente: 'estimado', motivo: 'no tiene botella con costo: se estimó por su precio' }
      : { cpm: 0, fuente: 'sin dato', motivo: 'no tiene costo ni precio de 10 ml' };
  }
  if (p10 > 0 && p10 / (10 * cpm) > RELACION_MAX) {
    return {
      cpm: Math.max(cpm, estimado), fuente: 'estimado',
      motivo: `su botella dice $${cpm.toFixed(2)}/ml, muy barato para lo que lo vendes: se usó $${estimado.toFixed(2)}/ml`,
    };
  }
  return { cpm, fuente: 'botellas', motivo: ignoradas ? `${ignoradas} botella${ignoradas > 1 ? 's' : ''} con costo raro no se usó` : '' };
}

/** Cuántos decants lleva el paquete: los fijos, los que se eligen o 1 si es sorpresa. */
export function decantsDelPaquete(pq) {
  const items = (pq && pq.items || []).filter(Boolean);
  if (pq && pq.esSorpresa) return 1;
  if (pq && pq.esPersonalizable) return Math.min(+pq.maxSeleccion || 3, items.length || Infinity);
  return items.length;
}

const promedio = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/**
 * Costo, ganancia y descuento del paquete en cada tamaño.
 * @param {object} pq  El paquete ({items, precios, esPersonalizable, maxSeleccion, esSorpresa}).
 * @param {Map<string,object>} perfumesPorId
 * @param {{costosOp?:object, relacion?:number}} [opc]
 * @returns {{n:number, tallas:Array<{talla:string, precio:number, sueltos:number, descuentoPct:number,
 *   costo:number, costoPeor:number, ganancia:number, margen:number}>, dudosos:Array<{nombre:string, motivo:string}>,
 *   sinCosto:string[]}}
 *   Si se eligen perfumes, `costo` es con el promedio y `costoPeor` con los más caros.
 */
export function analisisPaquete(pq, perfumesPorId, { costosOp = {}, relacion = RELACION_BASE } = {}) {
  const items = ((pq && pq.items) || []).filter(Boolean);
  const n = decantsDelPaquete(pq);
  const op = costosOp || {};
  const porDecant = (+op.botella || 0) + (+op.etiqueta || 0);
  const bolsa = +op.bolsa || 0;
  const datos = items.map(it => {
    const p = perfumesPorId.get(it.id) || null;
    const c = p ? costoMlConfiable(p, relacion) : { cpm: 0, fuente: 'sin dato', motivo: 'ya no está en tu catálogo' };
    return { nombre: it.nombre || (p && p.nombre) || '', p, ...c };
  });
  const dudosos = datos.filter(d => d.fuente === 'estimado' || (d.fuente === 'botellas' && d.motivo)).map(d => ({ nombre: d.nombre, motivo: d.motivo }));
  const sinCosto = datos.filter(d => !d.cpm).map(d => d.nombre);
  // Un perfume sin ningún dato cuenta con el promedio de los demás (y se avisa en sinCosto).
  const cpms = datos.filter(d => d.cpm).map(d => d.cpm);
  const cpmProm = promedio(cpms);
  const cpmPeor = promedio([...cpms].sort((a, b) => b - a).slice(0, n));

  const tallas = TALLAS_PAQUETE.map(talla => {
    const precio = +((pq && pq.precios) || {})[talla] || 0;
    if (!precio || !n || !cpms.length) return null;
    const ml = +talla;
    const sueltosItem = datos.map(d => +(((d.p && d.p.precios) || {})[talla]) || 0).filter(Boolean);
    const sueltos = Math.round(promedio(sueltosItem) * n);
    const costo = n * (ml * cpmProm + porDecant) + bolsa;
    const costoPeor = n * (ml * cpmPeor + porDecant) + bolsa;
    const ganancia = precio - costo;
    return {
      talla, precio, sueltos,
      descuentoPct: sueltos ? Math.round((1 - precio / sueltos) * 100) : 0,
      costo: Math.round(costo), costoPeor: Math.round(costoPeor),
      ganancia: Math.round(ganancia),
      margen: Math.round((ganancia / precio) * 100),
    };
  }).filter(Boolean);
  return { n, tallas, dudosos, sinCosto };
}

/**
 * Precio sugerido: lo que cuestan sueltos menos el descuento, sin bajar del
 * margen mínimo, y terminado en 9 (209, 349…).
 */
export function precioSugerido({ sueltos, costoPeor }, { descuento = 0.18, margenMin = 0.4 } = {}) {
  const porDescuento = sueltos * (1 - descuento);
  const porMargen = costoPeor / (1 - margenMin);
  const base = Math.max(porDescuento, porMargen);
  return Math.ceil((base - 9) / 10) * 10 + 9;   // el primero que termina en 9 y no baja de base
}
