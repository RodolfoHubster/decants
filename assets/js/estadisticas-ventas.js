/**
 * estadisticas-ventas.js — Qué se mueve: piezas vendidas por perfume, género,
 * talla y día. Sin DOM.
 *
 * Todo parte de "piezas": cada decant vendido es una pieza (un combo de 3 son
 * 3 piezas, cada una de su perfume y género) y cada botella completa también.
 * Las botellas completas salen de dos lados: ventas con talla "Completo" y
 * encargos entregados (ordenes_completos), que no crean venta.
 */
import { tipoDeVenta, mlDeTalla } from './rentabilidad.js';
import { aMs } from './alertas.js';

export const GENEROS = ['Caballero', 'Dama', 'Unisex'];
export const SIN_GENERO = 'Sin género';
export const TALLAS_DECANT = [2, 3, 5, 10, 30];

const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "Caballero" | "Dama" | "Unisex" | "Sin género", aceptando hombre/mujer/etc. */
export function generoNormal(g) {
  const t = norm(g);
  if (/^(caballero|hombre|masculino|male|men)/.test(t)) return 'Caballero';
  if (/^(dama|mujer|femenino|female|women)/.test(t)) return 'Dama';
  if (/^unisex/.test(t)) return 'Unisex';
  return SIN_GENERO;
}

/**
 * Aplana ventas y encargos en piezas.
 * @param {Array} ventas  Sin canceladas.
 * @param {{perfumes?:Array, completos?:Array, encargos?:Array, ctx?:object}} datos
 *   perfumes: los decants (para el género); completos: perfumes_completos;
 *   encargos: ordenes_completos; ctx: contextoRentabilidad (reconoce accesorios).
 * @returns {Array<{clave,nombre,marca,genero,tipo:'decant'|'completo',ml,piezas,importe,t}>}
 */
export function piezasVendidas(ventas, { perfumes = [], completos = [], encargos = [], ctx = null } = {}) {
  const porId = new Map((perfumes || []).map(p => [p.id, p]));
  const porNombre = new Map();
  [...(completos || []), ...(perfumes || [])].forEach(p => {
    const k = norm(p && p.nombre);
    if (k && !porNombre.has(k)) porNombre.set(k, p);
  });
  const out = [];
  const add = (p, nombre, marca, extra) => {
    const n = (nombre || (p && p.nombre) || 'Sin nombre').trim();
    out.push({
      clave: `${extra.tipo}:${(p && p.id) || norm(n + ' ' + (marca || ''))}`,
      nombre: n,
      marca: marca || (p && p.marca) || '',
      genero: generoNormal(p && p.genero),
      ...extra,
    });
  };

  (ventas || []).forEach(v => {
    if (!v || v.estado === 'cancelada') return;
    const tipo = tipoDeVenta(v, ctx);
    const cant = Number(v.cantidad) || 1;
    const t = aMs(v.creadoEn);
    const importe = (Number(v.precio) || 0) * cant;
    if (tipo === 'decant') {
      const p = porId.get(v.perfumeId);
      add(p, v.perfumeNombre, v.perfumeMarca, { tipo: 'decant', ml: mlDeTalla(v.talla) * cant, piezas: cant, importe, t });
    } else if (tipo === 'paquete') {
      const items = v.paqueteItems.filter(Boolean);
      const ml = mlDeTalla(v.talla);
      items.forEach(it => {
        const p = porId.get(it.id);
        add(p, it.nombre, it.marca, { tipo: 'decant', ml: ml * cant, piezas: cant, importe: importe / items.length, t });
      });
    } else if (tipo === 'completo') {
      const p = porId.get(v.perfumeId) || porNombre.get(norm(v.perfumeNombre));
      add(p, v.perfumeNombre, v.perfumeMarca, { tipo: 'completo', ml: 0, piezas: cant, importe, t });
    }
  });

  (encargos || []).forEach(e => {
    if (!e || e.estado !== 'entregado') return;
    const p = porNombre.get(norm(e.perfume));
    add(p, e.perfume, e.marca, {
      tipo: 'completo', ml: 0, piezas: 1, importe: Number(e.precio) || 0,
      t: aMs(e.actualizadoEn) || aMs(e.creadoEn),
    });
  });
  return out;
}

/** ml de cada pieza (un decant de 5 ml → 5); botellas completas → 0. */
export const mlPorPieza = x => (x && x.tipo === 'decant' && x.piezas > 0 ? Math.round(x.ml / x.piezas) : 0);

/**
 * Piezas dentro de [desde, hasta) y, si se piden, de un tipo, un género y un
 * tamaño. Con `conUnisex`, Hombre y Mujer también traen los unisex (los usan
 * los dos; en la lista salen marcados).
 */
export function filtrarPiezas(piezas, { desde = 0, hasta = Infinity, tipo = '', genero = '', ml = 0, conUnisex = false } = {}) {
  const generoOk = x => !genero || x.genero === genero
    || (conUnisex && x.genero === 'Unisex' && (genero === 'Caballero' || genero === 'Dama'));
  return (piezas || []).filter(x => x.t >= desde && x.t < hasta
    && (!tipo || x.tipo === tipo) && generoOk(x) && (!ml || mlPorPieza(x) === Number(ml)));
}

/** Totales por género (y el total general). */
export function resumenPorGenero(piezas) {
  const vacio = () => ({ piezas: 0, ml: 0, importe: 0, perfumes: 0 });
  const res = { total: vacio() };
  const distintos = { total: new Set() };
  [...GENEROS, SIN_GENERO].forEach(g => { res[g] = vacio(); distintos[g] = new Set(); });
  (piezas || []).forEach(x => {
    [x.genero, 'total'].forEach(g => {
      res[g].piezas += x.piezas;
      res[g].ml += x.ml;
      res[g].importe += x.importe;
      distintos[g].add(x.clave);
    });
  });
  Object.keys(res).forEach(g => { res[g].perfumes = distintos[g].size; });
  return res;
}

/**
 * Ranking completo de perfumes: más piezas primero; empate, más dinero.
 * `porTalla` dice cuántos decants de cada tamaño ({5: 20, 10: 8}).
 */
export function rankingPerfumes(piezas) {
  const por = new Map();
  (piezas || []).forEach(x => {
    const g = por.get(x.clave) || { clave: x.clave, nombre: x.nombre, marca: x.marca, genero: x.genero, tipo: x.tipo, piezas: 0, ml: 0, importe: 0, ultima: 0, porTalla: {} };
    const talla = mlPorPieza(x);
    if (talla) g.porTalla[talla] = (g.porTalla[talla] || 0) + x.piezas;
    g.piezas += x.piezas;
    g.ml += x.ml;
    g.importe += x.importe;
    if (x.t > g.ultima) g.ultima = x.t;
    por.set(x.clave, g);
  });
  return [...por.values()].sort((a, b) => b.piezas - a.piezas || b.importe - a.importe || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Decants por talla en cada género: { Caballero: {2:n, 3:n, 5:n, 10:n, 30:n, otras:n}, ... }. */
export function tallasPorGenero(piezas) {
  const res = {};
  [...GENEROS, SIN_GENERO].forEach(g => { res[g] = { 2: 0, 3: 0, 5: 0, 10: 0, 30: 0, otras: 0 }; });
  (piezas || []).filter(x => x.tipo === 'decant' && x.piezas > 0).forEach(x => {
    const ml = Math.round(x.ml / x.piezas);
    res[x.genero][TALLAS_DECANT.includes(ml) ? ml : 'otras'] += x.piezas;
  });
  return res;
}

/** Piezas y dinero por día de la semana, empezando en lunes. */
export function porDiaSemana(piezas) {
  const dias = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(d => ({ dia: d, piezas: 0, importe: 0 }));
  (piezas || []).forEach(x => {
    if (!x.t) return;
    const i = (new Date(x.t).getDay() + 6) % 7;
    dias[i].piezas += x.piezas;
    dias[i].importe += x.importe;
  });
  return dias;
}

/** Periodo anterior del mismo largo: [desde - largo, desde). Sin periodo (todo) → null. */
export function periodoAnterior(desde, ahora) {
  if (!desde || desde >= ahora) return null;
  return { desde: desde - (ahora - desde), hasta: desde };
}

/** Cambio en % contra el periodo anterior; null si antes no hubo nada. */
export function cambioPct(actual, antes) {
  if (!antes) return null;
  return Math.round(((actual - antes) / antes) * 100);
}

const GEN_TEXTO = { Caballero: 'hombre', Dama: 'mujer', Unisex: 'unisex' };
const porc = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const pesos = n => `$${Math.round(n).toLocaleString('es-MX')}`;

/**
 * Lo que vale la pena notar del periodo, en frases cortas.
 * @param {Array} piezas  Las del periodo, con los mismos filtros que la lista.
 * @param {{anteriores?:Array|null}} [opc]  Las del periodo anterior (mismos
 *   filtros), para ver qué sube y qué baja.
 * @returns {Array<{icono:string, texto:string}>}
 */
export function observaciones(piezas, { anteriores = null } = {}) {
  const lista = piezas || [];
  const total = lista.reduce((s, x) => s + x.piezas, 0);
  const out = [];
  if (!total) return out;
  const rank = rankingPerfumes(lista);

  // Qué tanto depende la venta de unos cuantos perfumes.
  if (rank.length >= 8) {
    const top5 = rank.slice(0, 5).reduce((s, r) => s + r.piezas, 0);
    out.push({ icono: 'bi-bullseye', texto: `Tus 5 perfumes más vendidos son el ${porc(top5, total)}% de las piezas: que nunca te falten.` });
  }

  // El tamaño que más se lleva cada género (con al menos 10 decants para no adivinar).
  const tallas = tallasPorGenero(lista);
  GENEROS.forEach(g => {
    const fila = tallas[g];
    const suma = TALLAS_DECANT.reduce((s, k) => s + fila[k], 0);
    if (suma < 10) return;
    const [k, n] = TALLAS_DECANT.map(t => [t, fila[t]]).sort((a, b) => b[1] - a[1])[0];
    out.push({ icono: 'bi-droplet-half', texto: `En ${GEN_TEXTO[g]} el tamaño que más se lleva es el de ${k} ml (${porc(n, suma)}% de sus decants).` });
  });

  // El mejor día contra un día normal.
  const dias = porDiaSemana(lista);
  const mejor = [...dias].sort((a, b) => b.piezas - a.piezas)[0];
  const otros = dias.filter(d => d !== mejor);
  const normal = otros.reduce((s, d) => s + d.piezas, 0) / otros.length;
  if (mejor.piezas >= 5 && normal > 0 && mejor.piezas / normal >= 1.5) {
    out.push({ icono: 'bi-calendar-check', texto: `El ${mejor.dia.toLowerCase()} vendes ${(mejor.piezas / normal).toFixed(1)} veces lo de un día normal: buen día para publicar y tener todo surtido.` });
  }

  // Lo que más subió y lo que más bajó contra el periodo anterior (3 piezas o más).
  if (anteriores && anteriores.length) {
    const rankAntes = rankingPerfumes(anteriores);
    const antes = new Map(rankAntes.map(r => [r.clave, r.piezas]));
    const ahora = new Set(rank.map(r => r.clave));
    const cambios = [
      ...rank.map(r => ({ r, d: r.piezas - (antes.get(r.clave) || 0) })),
      ...rankAntes.filter(r => !ahora.has(r.clave)).map(r => ({ r, d: -r.piezas })),
    ];
    const sube = cambios.filter(c => c.d >= 3).sort((a, b) => b.d - a.d)[0];
    const baja = cambios.filter(c => c.d <= -3).sort((a, b) => a.d - b.d)[0];
    if (sube) out.push({ icono: 'bi-arrow-up-right', texto: `${sube.r.nombre} viene subiendo: ${sube.d} piezas más que en el periodo anterior.` });
    if (baja) out.push({ icono: 'bi-arrow-down-right', texto: `${baja.r.nombre} bajó: ${-baja.d} piezas menos que en el periodo anterior.` });
  }

  // Cuánto pesan los unisex y cuál jala más.
  const unisex = lista.filter(x => x.genero === 'Unisex');
  const nUni = unisex.reduce((s, x) => s + x.piezas, 0);
  if (nUni && nUni < total) {
    out.push({ icono: 'bi-gender-ambiguous', texto: `Los unisex son el ${porc(nUni, total)}% de lo vendido; el que más se mueve es ${rankingPerfumes(unisex)[0].nombre}.` });
  }

  // El que más vende no siempre es el que más dinero deja.
  const porDinero = [...rank].sort((a, b) => b.importe - a.importe)[0];
  if (rank.length > 3 && porDinero.clave !== rank[0].clave) {
    out.push({ icono: 'bi-cash-coin', texto: `${rank[0].nombre} es el que más piezas vende, pero ${porDinero.nombre} es el que más dinero deja (${pesos(porDinero.importe)}).` });
  }
  return out;
}
