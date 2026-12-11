// Importar precios desde un Excel o CSV (Perfumes → "Importar precios").
// Lee la tabla, encuentra cada perfume por nombre y marca y arma lo que cambiaría.
// Una celda vacía no toca nada: nunca borra un precio ni apaga un tamaño.

import { TALLAS_DECANT } from './disponibilidad.js';

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/** Nombre comparable: sin acentos ni mayúsculas, sin el "(agotado)" que agrega el Excel. */
export const claveNombre = s => norm(s).replace(/\s*\((agotado|archivado)\)$/, '').trim();

/** "$1,060" → 1060 · 95.4 → 95 · "" / "Agotado" / 0 → null. */
export function numeroDePrecio(v) {
  if (typeof v === 'number') return Number.isFinite(v) && Math.round(v) > 0 ? Math.round(v) : null;
  const s = String(v ?? '').replace(/[$\s,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return n > 0 ? n : null;
}

/** CSV a filas. Acepta coma o punto y coma (el Excel en español a veces guarda con ;). */
export function leerCsv(texto) {
  const s = String(texto ?? '').replace(/^\uFEFF/, '');
  const primera = s.split(/\r?\n/, 1)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (comillas) {
      if (c === '"' && s[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

/**
 * Columnas de la tabla. Necesita "Perfume" o "Nombre" y al menos un tamaño.
 * De varias columnas del mismo tamaño gana la del precio nuevo ("5 ml 2027", "30 ml (nuevo)")
 * sobre la sola ("5ml"); nunca "hoy", "ganancia", "ahorro" ni "costo".
 */
export function leerEncabezado(fila) {
  const celdas = (fila || []).map(norm);
  const nombre = celdas.findIndex(c => c === 'perfume' || c === 'nombre');
  if (nombre < 0) return null;
  const tallas = {}, peso = {};
  celdas.forEach((c, i) => {
    const m = /^(\d+)\s*ml\b(.*)$/.exec(c);
    if (!m || !TALLAS_DECANT.includes(m[1])) return;
    const resto = m[2];
    if (/hoy|ganancia|ahorro|costo|margen|antes|actual|anterior/.test(resto)) return;
    const p = /20\d\d|nuevo|precio|propuesto/.test(resto) ? 2 : resto.trim() === '' ? 1 : 0;
    if (p && p > (peso[m[1]] || 0)) { tallas[m[1]] = i; peso[m[1]] = p; }
  });
  if (!Object.keys(tallas).length) return null;
  return { nombre, marca: celdas.indexOf('marca'), tallas };
}

/**
 * Lo que cambiaría. `hojas`: [{nombre, filas}] (de leerXlsx, o una sola con leerCsv).
 * → {cambios:[{id, nombre, marca, items:[{talla, antes, despues, nuevo}]}], sinCoincidir, iguales, tallas}
 *   o {error} si no hay tabla de precios.
 */
export function compararPrecios(hojas, perfumes) {
  for (const h of hojas || []) {
    const i = (h.filas || []).findIndex(f => leerEncabezado(f));
    if (i >= 0) return compararFilas(h.filas.slice(i + 1), leerEncabezado(h.filas[i]), perfumes || []);
  }
  return { error: 'No encontré la tabla de precios. Necesito una columna "Perfume" (o "Nombre") y columnas de tamaño como "5 ml 2027" o "5ml".' };
}

function compararFilas(filas, enc, perfumes) {
  const porClave = new Map(), porNombre = new Map();
  const meter = (mapa, k, p) => mapa.set(k, mapa.has(k) ? 'varios' : p);
  perfumes.filter(p => p.archivado !== true).forEach(p => {
    meter(porClave, `${claveNombre(p.nombre)}|${norm(p.marca)}`, p);
    meter(porNombre, claveNombre(p.nombre), p);
  });

  const cambios = [], sinCoincidir = [], vistos = new Set();
  let iguales = 0;
  for (const f of filas) {
    const nombre = String(f[enc.nombre] ?? '').trim();
    if (!nombre) continue;
    const precios = {};
    for (const [t, i] of Object.entries(enc.tallas)) {
      const n = numeroDePrecio(f[i]);
      if (n) precios[t] = n;
    }
    if (!Object.keys(precios).length) continue;            // notas, separadores, archivados sin precio
    const marca = enc.marca >= 0 ? String(f[enc.marca] ?? '').trim() : '';

    let p = marca ? porClave.get(`${claveNombre(nombre)}|${norm(marca)}`) : undefined;
    if (!p) p = porNombre.get(claveNombre(nombre));         // la marca escrita distinto
    if (!p || p === 'varios') {
      sinCoincidir.push({ nombre, marca, motivo: p === 'varios' ? 'repetido' : 'noEsta' });
      continue;
    }
    if (vistos.has(p.id)) continue;                         // si viene dos veces, manda la primera
    vistos.add(p.id);

    const items = [];
    for (const t of TALLAS_DECANT) {
      if (!(t in precios)) continue;
      const antes = Number((p.precios || {})[t]) || 0;
      if (antes === precios[t]) continue;
      items.push({ talla: t, antes: antes || null, despues: precios[t], nuevo: !antes });
    }
    if (items.length) cambios.push({ id: p.id, nombre: p.nombre, marca: p.marca || '', items });
    else iguales++;
  }
  return { cambios, sinCoincidir, iguales, tallas: TALLAS_DECANT.filter(t => t in enc.tallas) };
}

/** Por tamaño: cuántos suben, bajan o se empiezan a vender. */
export function resumenPorTalla(cambios) {
  const r = {};
  (cambios || []).forEach(c => c.items.forEach(it => {
    const x = r[it.talla] || (r[it.talla] = { suben: 0, bajan: 0, nuevos: 0 });
    if (it.nuevo) x.nuevos++;
    else if (it.despues > it.antes) x.suben++;
    else x.bajan++;
  }));
  return r;
}

/** Lo que se guarda en el perfume: por campo (`precios.5`) y la lista de tamaños con precio. */
export function datosDeCambio(perfume, items) {
  const datos = {};
  const precios = { ...((perfume && perfume.precios) || {}) };
  (items || []).forEach(it => { datos[`precios.${it.talla}`] = it.despues; precios[it.talla] = it.despues; });
  datos.tamanos = TALLAS_DECANT.filter(t => Number(precios[t]) > 0);
  return datos;
}

/** Para "Deshacer": regresa cada precio a como estaba (un tamaño nuevo vuelve a 0 = no se vende). */
export function itemsDeshacer(items) {
  return (items || []).map(it => ({ talla: it.talla, antes: it.despues, despues: it.antes || 0 }));
}

const celdaCsv = v => (v === '' || v == null) ? '' : `"${String(v).replace(/"/g, '""')}"`;

/** La lista de precios en CSV (Exportar Lista y el respaldo antes de importar). Se vuelve a importar tal cual. */
export function csvDePrecios(perfumes) {
  const activos = (perfumes || []).filter(p => p.archivado !== true);
  const archivados = (perfumes || []).filter(p => p.archivado === true);
  const lineas = ['Nombre,Marca,Familia,Categoria,Genero,' + TALLAS_DECANT.map(t => `${t}ml`).join(',')];
  activos.forEach(p => {
    const pr = p.precios || {};
    lineas.push([p.nombre, p.marca, p.familia, p.categoria, p.genero].map(v => celdaCsv(v || '')).concat(
      TALLAS_DECANT.map(t => (Number(pr[t]) > 0 ? Number(pr[t]) : ''))).join(','));
  });
  if (archivados.length) {
    lineas.push('', '--- PERFUMES ARCHIVADOS (NO EN EXHIBICIÓN) ---');
    archivados.forEach(p => lineas.push(`${celdaCsv(p.nombre || '')},${celdaCsv(p.marca || '')}`));
  }
  return lineas.join('\n') + '\n';
}
