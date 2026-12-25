/**
 * completo-decant.js — El puente entre un decant y su botella completa. Sin DOM.
 *
 *  - datosDesdeDecant: al dar de alta una botella completa, la ficha se llena
 *    con lo que ya tiene el decant (nombre, marca, foto, concentración, género,
 *    notas, duración, estela, ocasión y frase), sin usar la IA.
 *  - decantQueCoincide: liga las botellas que ya tenías con su decant (mismo
 *    nombre y marca, sin importar mayúsculas ni acentos).
 *  - tallasDe / resumenCompleto / completoVisible / mensajeBuscaCompleto: lo
 *    que la página del decant enseña ("También lo tenemos completo" o
 *    "¿Lo buscas en botella completa?").
 *
 * La botella completa guarda el id de su decant en `decantId`.
 *
 * Las marcadas con un toque (Botellas completas → "Marcar rápido") no tienen
 * ficha aparte: viven en el propio decant, `perfumes/{id}.completo = { activo,
 * tamanos: [100], precios: { px100: 1500 }, disponibilidad }`, y toman de él la
 * foto y la descripción. El precio es opcional. Si también existe una ficha en
 * `perfumes_completos` ligada a ese decant, manda la ficha (`juntarCompletos`).
 */
import { parsearFicha, nivel } from './ficha.js';

const sinAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const clave = t => sinAcento(t).replace(/[^a-z0-9]/g, '');
const mayuscula = s => s.charAt(0).toUpperCase() + s.slice(1);
const pesos = n => '$' + Number(n).toLocaleString('es-MX');

const GENEROS = ['Caballero', 'Dama', 'Unisex'];

/** "Eau de Parfum" → "EDP", como las opciones de Botellas Completas. '' si no se reconoce. */
export function concentracionDe(tipo) {
  const t = sinAcento(tipo);
  if (!t) return '';
  if (/elixir/.test(t)) return 'Elixir';
  if (/\b(oil|aceite)\b/.test(t)) return 'Oil';
  if (/toilette|\bedt\b/.test(t)) return 'EDT';
  if (/cologne|colonia|\bedc\b/.test(t)) return 'EDC';
  if (/eau de parfum|\bedp\b/.test(t)) return 'EDP';
  if (/parfum|extrait/.test(t)) return 'Parfum';
  return '';
}

/** "Alta (más de 8 h)" → "muy-duradera" (las opciones de longevidad del formulario). */
export function longevidadDe(texto) {
  const t = sinAcento(texto);
  if (!t) return '';
  const mas = t.match(/mas de\s*(\d+)/);
  const numeros = (t.match(/\d+/g) || []).map(Number);
  const horas = mas ? Number(mas[1]) + 1 : (numeros.length ? Math.max(...numeros) : 0);
  if (horas) {
    if (horas > 12) return 'eterna';
    if (horas > 8) return 'muy-duradera';
    if (horas > 6) return 'duradera';
    if (horas > 4) return 'moderada';
    return 'baja';
  }
  const n = nivel(t);
  return n === 3 ? 'muy-duradera' : n === 2 ? 'moderada' : n === 1 ? 'baja' : '';
}

/** "fuerte" → "pesada", "discreta" → "intima"… (las opciones de proyección). */
export function proyeccionDe(texto) {
  const t = sinAcento(texto);
  if (!t) return '';
  if (/enorme|bestia|brutal/.test(t)) return 'enorme';
  if (/pesada|fuerte|intensa/.test(t)) return 'pesada';
  if (/moderada|media/.test(t)) return 'moderada';
  if (/intima|discreta|suave|ligera|baja|cercana/.test(t)) return 'intima';
  return '';
}

/**
 * La ficha de la botella completa a partir del decant. Lo que el decant no
 * trae se queda vacío ('').
 */
export function datosDesdeDecant(d) {
  const f = parsearFicha(d?.descripcion);
  const notas = arr => arr.map(mayuscula).join(', ');
  const ideal = String(d?.descripcion || '').match(/^\s*ideal para:\s*(.+)$/im);
  let descripcion = f.estructurada ? f.frase : String(d?.descripcion || '').trim();
  if (f.notas.length) descripcion = `${descripcion}\n\nNotas: ${notas(f.notas)}`.trim();
  return {
    decantId: d?.id || '',
    nombre: d?.nombre || '',
    marca: d?.marca || '',
    imagen: d?.imagen || '',
    genero: GENEROS.includes(d?.genero) ? d.genero : '',
    concentracion: concentracionDe(d?.tipo),
    notasSalida: notas(f.salida),
    notasCorazon: notas(f.corazon),
    notasFondo: notas(f.fondo),
    ocasion: ideal ? ideal[1].trim() : '',
    longevidad: longevidadDe(f.duracion),
    proyeccion: proyeccionDe(f.estela),
    descripcion,
  };
}

/** El decant que es la misma botella (nombre y marca iguales); null si no hay uno solo. */
export function decantQueCoincide(completo, decants) {
  const nombre = clave(completo?.nombre);
  const marca = clave(completo?.marca);
  if (!nombre) return null;
  const iguales = (decants || []).filter(d => d && clave(d.nombre) === nombre
    && (!marca || !clave(d.marca) || clave(d.marca) === marca));
  return iguales.length === 1 ? iguales[0] : null;
}

/** Las tallas con precio de una botella completa, de menor a mayor: [{ ml, precio }]. */
export function tallasDe(precios) {
  return Object.entries(precios || {})
    .map(([k, v]) => ({ ml: Number((k.match(/^px(\d+)$/) || [])[1]), precio: Number(v) }))
    .filter(t => t.ml > 0 && t.precio > 0)
    .sort((a, b) => a.ml - b.ml);
}

// ── Marcadas con un toque desde el decant ───────────────────────────────────

/** Tamaños en los que se venden las botellas. */
const MEDIDAS = [30, 40, 50, 60, 75, 80, 90, 100, 105, 110, 120, 125, 150, 200];

/**
 * De cuántos ml es la botella: la que tienes en uso y, si esa cifra no es un
 * tamaño de venta (87 ml = una ya empezada), el siguiente hacia arriba.
 */
export function tamanoBotella(decant) {
  const lotes = Array.isArray(decant?.lotes) ? decant.lotes : [];
  const activo = lotes.find(l => l && l.id === decant.loteActivo);
  const medidas = [activo, ...lotes].map(l => Number(l?.tamano)).filter(n => n >= 20);
  const exacta = medidas.find(n => MEDIDAS.includes(n));
  if (exacta) return exacta;
  if (!medidas.length) return 100;
  return MEDIDAS.find(m => m >= medidas[0]) || Math.round(medidas[0]);
}

/** Lo que se guarda al marcarlo por primera vez: sin precio, "pregunta disponibilidad". */
export function completoNuevo(decant) {
  return { activo: true, tamanos: [tamanoBotella(decant)], precios: {}, disponibilidad: 'preguntar' };
}

/** Los tamaños de una botella completa, con o sin precio: [{ ml, precio|null }]. */
export function tamanosDe(c) {
  const con = tallasDe(c?.precios);
  const mls = new Set(con.map(t => t.ml));
  const sin = (Array.isArray(c?.tamanos) ? c.tamanos : []).map(Number)
    .filter(ml => ml > 0 && !mls.has(ml)).map(ml => ({ ml, precio: null }));
  return [...con, ...sin].sort((a, b) => a.ml - b.ml);
}

/** El decant marcado como botella completa, con la forma de `perfumes_completos`. null si no va. */
export function completoDesdeDecant(d) {
  if (!d?.completo?.activo || d.archivado === true || d.activo === false) return null;
  const c = d.completo;
  return {
    ...datosDesdeDecant(d), id: d.id, desdeDecant: true, activo: true,
    tamanos: Array.isArray(c.tamanos) ? c.tamanos : [], precios: c.precios || {},
    disponibilidad: c.disponibilidad || 'preguntar',
  };
}

/** ¿Esta ficha es la botella de ese decant? */
export function esSuFicha(ficha, decant) {
  return !!ficha && !!decant && (ficha.decantId ? ficha.decantId === decant.id : !!decantQueCoincide(ficha, [decant]));
}

/**
 * Todo lo que se enseña en "Perfumes completos": las fichas y los decants
 * marcados, por nombre. Con ficha propia, el decant no se repite (aunque la
 * ficha esté oculta o agotada: esa es la que manda).
 */
export function juntarCompletos(fichas, decants) {
  const marcados = (decants || []).filter(d => !(fichas || []).some(f => esSuFicha(f, d)))
    .map(completoDesdeDecant).filter(Boolean);
  return [...(fichas || []).filter(completoVisible), ...marcados]
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

/** "Botella de 100 ml", "Botellas de 50 y 100 ml" o "Botella completa". */
export function nombreTamanos(c) {
  const mls = tamanosDe(c).map(t => t.ml);
  if (!mls.length) return 'Botella completa';
  return mls.length === 1 ? `Botella de ${mls[0]} ml` : `Botellas de ${mls.slice(0, -1).join(', ')} y ${mls[mls.length - 1]} ml`;
}

/** El WhatsApp de una botella completa: pregunta el precio solo si no lo pusiste. */
export function mensajeCompleto(c) {
  const t = tamanosDe(c), con = t.filter(x => x.precio);
  const quien = `*${c?.nombre || ''}*${c?.marca ? ` de ${c.marca}` : ''}`;
  const tam = t.length === 1 ? ` de ${t[0].ml} ml` : '';
  const lista = con.length ? ` (${con.map(x => `${x.ml} ml: ${pesos(x.precio)}`).join(', ')})` : '';
  const cierre = con.length ? '¿Está disponible?' : '¿Está disponible y qué precio tiene?';
  const accion = c?.disponibilidad === 'bajo-pedido' ? 'Quiero hacer un pedido de'
    : c?.disponibilidad === 'en-stock' ? 'Me interesa comprar' : 'Me interesa';
  return `Hola! ${accion} la botella completa${tam} de ${quien}${lista}. ${cierre} 🌸`;
}

/** Se enseña en la tienda: visible y no agotada. */
export function completoVisible(c) {
  return !!c && c.activo !== false && c.disponibilidad !== 'agotado';
}

/** Lo que dice la tarjeta "También lo tenemos completo". */
export function resumenCompleto(c) {
  const tallas = tallasDe(c?.precios);
  const titulo = nombreTamanos(c);
  const minimo = tallas.length ? Math.min(...tallas.map(t => t.precio)) : 0;
  const precio = !minimo ? '' : tallas.length === 1 ? pesos(minimo) : `Desde ${pesos(minimo)}`;
  const entrega = c?.disponibilidad === 'bajo-pedido' ? 'Bajo pedido'
    : c?.disponibilidad === 'preguntar' ? 'Pregunta disponibilidad' : 'Entrega inmediata';
  return { titulo, precio, entrega };
}

/** El WhatsApp de "¿Lo buscas en botella completa?" desde la página del decant. */
export function mensajeBuscaCompleto(p, url = '') {
  const nombre = `*${p?.nombre || ''}*${p?.marca ? ` de ${p.marca}` : ''}`;
  return `Hola! Vi el ${nombre} en decant. ¿Lo tienes en botella completa? ¿Qué precio tiene? 🌸${url ? `\n${url}` : ''}`;
}
