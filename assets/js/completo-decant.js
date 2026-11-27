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

/** Se enseña en la tienda: visible y no agotada. */
export function completoVisible(c) {
  return !!c && c.activo !== false && c.disponibilidad !== 'agotado';
}

/** Lo que dice la tarjeta "También lo tenemos completo". */
export function resumenCompleto(c) {
  const tallas = tallasDe(c?.precios);
  const mls = tallas.map(t => t.ml);
  const titulo = !mls.length ? 'Botella completa'
    : mls.length === 1 ? `Botella de ${mls[0]} ml`
    : `Botellas de ${mls.slice(0, -1).join(', ')} y ${mls[mls.length - 1]} ml`;
  const minimo = tallas.length ? Math.min(...tallas.map(t => t.precio)) : 0;
  const precio = !minimo ? '' : tallas.length === 1 ? pesos(minimo) : `Desde ${pesos(minimo)}`;
  const entrega = c?.disponibilidad === 'bajo-pedido' ? 'Bajo pedido' : 'Entrega inmediata';
  return { titulo, precio, entrega };
}

/** El WhatsApp de "¿Lo buscas en botella completa?" desde la página del decant. */
export function mensajeBuscaCompleto(p, url = '') {
  const nombre = `*${p?.nombre || ''}*${p?.marca ? ` de ${p.marca}` : ''}`;
  return `Hola! Vi el ${nombre} en decant. ¿Lo tienes en botella completa? ¿Qué precio tiene? 🌸${url ? `\n${url}` : ''}`;
}
