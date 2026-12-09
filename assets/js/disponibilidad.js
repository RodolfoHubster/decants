/**
 * disponibilidad.js — Qué tamaños de decant y qué colores PRO hay ahorita.
 * Sin DOM.
 *
 * Son apagadores de envases, para toda la tienda (panel → Ajustes →
 * Disponibilidad): si se te acabaron las botellitas de 30 ml, apagas el 30 ml
 * y sale "Agotado" en todos los perfumes; si no tienes PRO rosa de 5 ml,
 * apagas ese color en 5 ml. Se guardan en config/tienda:
 *   tallasApagadas: ['30']                 (el 2 ml también usa disable2ml, el de antes)
 *   proApagados: { '5': ['rosa'], '10': [] }
 * Los paquetes no se tocan: sus "tallas" son de otro tipo.
 */
import { COLORES_PRO, TALLAS_PRO } from './pro.js?v=2';

/** Los tamaños de decant que vendes, de chico a grande. */
export const TALLAS_DECANT = ['2', '3', '5', '10', '30'];

const orden = (a, b) => Number(a) - Number(b);

/** Lo guardado en config/tienda, limpio: { apagadas: Set, proApagados: { '5': Set, '10': Set } }. */
export function disponibilidadDe(tienda) {
  const apagadas = new Set((Array.isArray(tienda?.tallasApagadas) ? tienda.tallasApagadas : []).map(String));
  if (tienda?.disable2ml) apagadas.add('2');
  const proApagados = {};
  TALLAS_PRO.forEach(t => {
    const lista = tienda?.proApagados?.[t];
    proApagados[t] = new Set(Array.isArray(lista) ? lista.map(String) : []);
  });
  return { apagadas, proApagados };
}

/** ¿Ese tamaño está a la venta? (sin configuración, todos sí) */
export function tallaEncendida(disp, talla) {
  return !disp?.apagadas?.has(String(talla));
}

/** Los colores PRO que hay en ese tamaño, en el orden de siempre. */
export function coloresDe(disp, talla) {
  const apagados = disp?.proApagados?.[String(talla)];
  return COLORES_PRO.filter(c => !apagados || !apagados.has(c.id));
}

/** El color que se queda elegido: el mismo si sigue habiendo; si no, el primero que haya (o null). */
export function colorParaTalla(disp, talla, colorId) {
  const cs = coloresDe(disp, talla);
  return cs.some(c => c.id === colorId) ? colorId : (cs[0]?.id || null);
}

/** Los colores que hay en algún tamaño (para la explicación del PRO). */
export function coloresConAlguno(disp) {
  return COLORES_PRO.filter(c => TALLAS_PRO.some(t => coloresDe(disp, t).some(x => x.id === c.id)));
}

/**
 * Lo que se guarda al prender o apagar un tamaño: la lista nueva y, para la
 * tienda que aún lee el dato viejo, disable2ml.
 * @returns {{tallasApagadas:string[], disable2ml:boolean}}
 */
export function conTalla(disp, talla, encendida) {
  const s = new Set(disp?.apagadas || []);
  if (encendida) s.delete(String(talla)); else s.add(String(talla));
  return { tallasApagadas: [...s].sort(orden), disable2ml: s.has('2') };
}

/** La lista de colores apagados de un tamaño PRO después de prender o apagar uno. */
export function conColor(disp, talla, colorId, encendido) {
  const s = new Set(disp?.proApagados?.[String(talla)] || []);
  if (encendido) s.delete(colorId); else s.add(colorId);
  return COLORES_PRO.map(c => c.id).filter(id => s.has(id));
}
