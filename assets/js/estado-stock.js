/**
 * estado-stock.js — Cuándo un perfume está agotado o por acabarse, según lo que
 * queda en sus botellas. Sin DOM.
 *
 * Mira la botella en uso (`loteActivo`) y las compradas después; las anteriores
 * se dan por terminadas. Antes se sumaban TODAS las botellas: con una vieja a la
 * que le faltaban ventas por registrar, el perfume nunca llegaba al 100% y
 * poner "quedan 0 ml" en Estadísticas no lo marcaba agotado (o hasta lo
 * desmarcaba). Y vender un "Resto" lo marcaba agotado aunque hubiera otra
 * botella nueva esperando.
 *
 * Los ml salen de `consumoPorBotella` (rentabilidad.js), la misma cuenta que
 * muestra la tabla de botellas: ventas, paquetes, puntos externos y ajustes.
 */
import { consumoPorBotella, consumoDePerfume } from './rentabilidad.js';
import { usadoConMerma } from './merma.js';

/** Por debajo de esta fracción de lo que queda, "por acabarse" (el 85% usado de antes). */
export const UMBRAL_POR_ACABARSE = 0.15;

const NIVEL = { normal: 0, por_acabarse: 1, agotado: 2 };

const ajustada = (p, id) => {
  const l = (p && Array.isArray(p.lotes) ? p.lotes : []).find(x => x && x.id === id);
  return !!(l && parseFloat(l.mlAjuste));
};

/**
 * Lo que queda en la botella en uso y las que siguen.
 *
 * Con `merma` (merma.js) también se calcula lo que queda de verdad
 * (`restanteEstimado`): con eso se avisa "por acabarse" a tiempo. "Agotado"
 * sigue saliendo solo de lo registrado, para no esconder un perfume que
 * todavía tiene líquido.
 * @param {{merma?:number}} [opciones]
 * @returns {{estado:'normal'|'por_acabarse'|'agotado', restante:number, capacidad:number, restanteEstimado:number}}
 */
export function estadoStockAuto(p, ventas = [], consignados = [], { merma = 0 } = {}) {
  const { botellas, sinLote } = consumoPorBotella(p, ventas, consignados);
  let restante, capacidad, restanteEstimado;
  if (botellas.length) {
    const i = botellas.findIndex(b => b.id === p.loteActivo);
    const vigentes = botellas.slice(i === -1 ? botellas.length - 1 : i);
    restante = vigentes.reduce((s, b) => s + b.restante, 0);
    capacidad = vigentes.reduce((s, b) => s + b.tamano, 0);
    restanteEstimado = vigentes.reduce((s, b) => s + Math.max(0, b.tamano - usadoConMerma({
      usado: b.usado, tamano: b.tamano, cerrada: b.cerrada, ajustada: ajustada(p, b.id),
    }, merma)), 0);
  } else {
    // Perfumes de antes de los lotes: una sola botella suelta.
    const c = consumoDePerfume(p, ventas, consignados);
    capacidad = c.capacidad;
    restante = sinLote.resto ? 0 : Math.max(0, c.capacidad - c.usado);
    restanteEstimado = sinLote.resto ? 0 : Math.max(0, c.capacidad - usadoConMerma({ usado: c.usado, tamano: c.capacidad }, merma));
  }
  if (!(capacidad > 0)) return { estado: 'normal', restante: 0, capacidad: 0, restanteEstimado: 0 };
  const estado = restante <= 0 ? 'agotado'
    : restanteEstimado <= capacidad * UMBRAL_POR_ACABARSE ? 'por_acabarse' : 'normal';
  return { estado, restante, capacidad, restanteEstimado };
}

/**
 * El estado a guardar.
 * @param {string} actual    El que tiene el perfume.
 * @param {string} calculado El de estadoStockAuto.
 * @param {{soloSubir?:boolean}} [opciones]  Al registrar ventas solo se sube
 *   (normal → por acabarse → agotado): si faltan ventas por registrar no debe
 *   quitarte un agotado que pusiste a mano. Al medir la botella (Estadísticas),
 *   lo medido manda en los dos sentidos.
 * @returns {string|null} El nuevo estado, o null si no cambia.
 */
export function siguienteEstado(actual, calculado, { soloSubir = false } = {}) {
  const a = NIVEL[actual] !== undefined ? actual : 'normal';
  if (NIVEL[calculado] === undefined || calculado === a) return null;
  if (soloSubir && NIVEL[calculado] < NIVEL[a]) return null;
  return calculado;
}

/**
 * ¿El estado guardado no cuadra con lo que queda? Para "Revisar botellas" de
 * Estadísticas. null si cuadra, si el perfume no tiene datos de botella
 * (tamaño) o si está archivado.
 * @returns {null|{actual:string, sugerido:string, restante:number, capacidad:number}}
 */
export function estadoDesfasado(p, ventas = [], consignados = [], opciones = {}) {
  if (!p || p.archivado === true || p.isAccesorio) return null;
  const r = estadoStockAuto(p, ventas, consignados, opciones);
  if (!(r.capacidad > 0)) return null;
  const sugerido = siguienteEstado(p.estadoStock, r.estado);
  return sugerido ? { actual: p.estadoStock || 'normal', sugerido, restante: r.restanteEstimado, capacidad: r.capacidad } : null;
}

/** ¿El cambio baja la gravedad (agotado → disponible)? Esos se revisan a mano. */
export const esBajada = (actual, sugerido) => (NIVEL[sugerido] ?? 0) < (NIVEL[actual] ?? 0);
