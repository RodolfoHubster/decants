/**
 * descuento-cantidad.js — Descuento por llevar varios decants. Sin DOM.
 *
 * Entre más decants lleva el cliente, más barato le sale: 3 → 5 %, 5 → 7 %,
 * 10 → 10 %. Se cambia en Ajustes → Descuento por cantidad
 * (`config/tienda.descuentoCantidad = {activo, niveles:[{piezas, pct}]}`).
 *
 * Solo cuentan (y solo se descuentan) los decants sueltos, también los PRO.
 * Los paquetes ya traen su descuento, la sorpresa va a su precio de extra y
 * los accesorios no son decants.
 */

export const NIVELES_BASE = Object.freeze([
  { piezas: 3, pct: 5 },
  { piezas: 5, pct: 7 },
  { piezas: 10, pct: 10 },
]);

const PCT_MAX = 50;

/**
 * La configuración lista para usar: niveles válidos de menos a más piezas.
 * Sin nada guardado, los niveles de siempre y encendido.
 * @param {{activo?:boolean, niveles?:Array<{piezas:number, pct:number}>}|null} c
 * @returns {{activo:boolean, niveles:Array<{piezas:number, pct:number}>}}
 */
export function configDescuento(c) {
  if (!c || typeof c !== 'object') return { activo: true, niveles: NIVELES_BASE.map(n => ({ ...n })) };
  const porPiezas = new Map();
  (Array.isArray(c.niveles) ? c.niveles : []).forEach(n => {
    const piezas = Math.round(Number(n && n.piezas));
    const pct = Math.round(Number(n && n.pct) * 10) / 10;
    if (piezas >= 2 && pct > 0 && pct <= PCT_MAX) porPiezas.set(piezas, pct);
  });
  const niveles = [...porPiezas.entries()]
    .map(([piezas, pct]) => ({ piezas, pct }))
    .sort((a, b) => a.piezas - b.piezas);
  return { activo: c.activo !== false && niveles.length > 0, niveles };
}

/** ¿Este renglón del pedido cuenta para el descuento? Solo decants sueltos. */
export function cuentaParaDescuento(it) {
  if (!it) return false;
  if (it.esPaquete || it.esSorpresa) return false;
  if (Array.isArray(it.customItems) && it.customItems.length) return false;
  if (it.marca === 'Accesorios' || it.isAccesorio) return false;
  return parseFloat(it.size) > 0 && Number(it.price) > 0;
}

/**
 * Cuánto se descuenta y qué le falta al cliente para el siguiente nivel.
 * @param {Array} cart  Renglones del pedido (cart.js).
 * @param {object|null} config  `config/tienda.descuentoCantidad` (o ya normalizada).
 * @returns {{activo:boolean, piezas:number, base:number, pct:number, monto:number,
 *   nivel:{piezas:number,pct:number}|null, siguiente:{piezas:number,pct:number,faltan:number}|null,
 *   niveles:Array}}
 *   `base` es lo que suman los decants que cuentan; `monto`, el descuento en
 *   pesos enteros.
 */
export function descuentoDelCarrito(cart, config) {
  const conf = configDescuento(config);
  const lineas = (cart || []).filter(cuentaParaDescuento);
  const piezas = lineas.reduce((s, it) => s + (Number(it.qty) || 1), 0);
  const base = lineas.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 1), 0);
  const vacio = { activo: conf.activo, piezas, base, pct: 0, monto: 0, nivel: null, siguiente: null, niveles: conf.niveles };
  if (!conf.activo) return vacio;
  const nivel = [...conf.niveles].reverse().find(n => piezas >= n.piezas) || null;
  const sig = conf.niveles.find(n => n.piezas > piezas) || null;
  const pct = nivel ? nivel.pct : 0;
  return {
    ...vacio,
    pct,
    monto: Math.round(base * pct / 100),
    nivel,
    siguiente: sig ? { ...sig, faltan: sig.piezas - piezas } : null,
  };
}

/** Lo que paga el cliente: el total del pedido menos el descuento. */
export function totalConDescuento(totalPedido, desc) {
  return Math.max(0, (Number(totalPedido) || 0) - ((desc && desc.monto) || 0));
}

const decants = n => `${n} decant${n === 1 ? '' : 's'}`;

/**
 * El mensaje que empuja a llevar uno más (para la bolsa y el aviso al agregar).
 * @returns {{texto:string, avance:number, logrado:boolean}|null}  `avance` va
 *   de 0 a 1 hacia el siguiente nivel. null si no hay nada que decir.
 */
export function mensajeDescuento(desc) {
  if (!desc || !desc.activo || !desc.niveles || !desc.niveles.length) return null;
  const { piezas, nivel, siguiente } = desc;
  if (!siguiente) {
    return nivel ? { texto: `¡Tienes el ${nivel.pct}% de descuento, el más alto!`, avance: 1, logrado: true } : null;
  }
  const desde = nivel ? nivel.piezas : 0;
  const avance = Math.min(1, Math.max(0, (piezas - desde) / (siguiente.piezas - desde)));
  const falta = `Agrega ${siguiente.faltan === 1 ? '1 decant más' : `${siguiente.faltan} decants más`}`;
  if (!nivel) {
    return piezas
      ? { texto: `${falta} y te descontamos ${siguiente.pct}%`, avance, logrado: false }
      : { texto: `Llévate ${decants(siguiente.piezas)} y te descontamos ${siguiente.pct}%`, avance: 0, logrado: false };
  }
  return { texto: `Ya tienes ${nivel.pct}% de descuento. ${falta} y sube a ${siguiente.pct}%`, avance, logrado: true };
}

/** "3 decants −5% · 5 −7% · 10 −10%" para la ficha del perfume. */
export function resumenNiveles(config) {
  const conf = configDescuento(config);
  if (!conf.activo) return '';
  return conf.niveles.map((n, i) => `${i ? n.piezas : decants(n.piezas)} −${n.pct}%`).join(' · ');
}
