/**
 * merma.js — Lo que se va de cada botella sin registrarse: probadas, lo que
 * usas o regalas, lo que se queda en el embudo o la jeringa. Sin DOM.
 *
 * Se aprende sola de las botellas que ya se terminaron (las anteriores a la que
 * está en uso): si una de 100 ml se acabó y solo hay 80 ml vendidos, la merma
 * es 20%. Con eso, en la botella en uso, 60 ml vendidos son ~75 ml que en
 * realidad ya se fueron, y el "por acabarse" llega a tiempo.
 *
 * Cuenta lo registrado (ventas, paquetes, puntos externos), no el ajuste de
 * líquido: si a una botella terminada le diste "Ajústala" para cerrarla, ese
 * ajuste es justo su merma.
 *
 * No cuentan para aprender:
 *  - las que se cerraron vendiendo el "Resto" (no se sabe cuántos ml llevaba),
 *  - las que tienen registrado menos de la mitad (les faltan ventas o son de
 *    otra botella: con "Revisar botellas" de Estadísticas se acomodan).
 */
import { consumoPorBotella } from './rentabilidad.js';

/** Más de esto ya no es merma sino ventas sin registrar: se topa aquí. */
export const MERMA_MAX = 0.4;
/** Una botella terminada sirve para aprender si tiene registrado al menos esto. */
export const MINIMO_REGISTRADO = 0.5;

/** Botellas terminadas que sirven para aprender: [{ tamano, usado }] (usado = lo registrado). */
export function botellasParaMerma(p, ventas, consignados = []) {
  const { botellas } = consumoPorBotella(p, ventas, consignados);
  if (botellas.length < 2) return [];
  const i = botellas.findIndex(b => b.id === p.loteActivo);
  const terminadas = botellas.slice(0, i === -1 ? botellas.length - 1 : i);
  return terminadas
    .map(b => ({ ...b, registrado: Math.min(b.tamano, Math.max(0, Number(b.ml) || 0)) }))
    .filter(b => !b.cerrada && b.tamano > 0 && b.registrado >= b.tamano * MINIMO_REGISTRADO)
    .map(b => ({ tamano: b.tamano, usado: b.registrado }));
}

const fraccion = bs => {
  const total = bs.reduce((s, b) => s + b.tamano, 0);
  if (!(total > 0)) return null;
  const falta = bs.reduce((s, b) => s + Math.max(0, b.tamano - b.usado), 0);
  return Math.min(MERMA_MAX, falta / total);
};

/** La merma de un perfume (0 a MERMA_MAX), o null si todavía no se terminó ninguna botella útil. */
export function mermaDePerfume(p, ventas, consignados = []) {
  return fraccion(botellasParaMerma(p, ventas, consignados));
}

/** Tu merma promedio con todas las botellas terminadas (0 si aún no hay). */
export function mermaGeneral(perfumes, ventas, consignados = []) {
  const r = fraccion((perfumes || []).flatMap(p => botellasParaMerma(p, ventas, consignados)));
  return r === null ? 0 : r;
}

/**
 * La merma que se usa para un perfume: la suya si ya se aprendió, si no la
 * general.
 * @returns {{merma:number, propia:boolean}}
 */
export function mermaPara(p, ventas, consignados = [], general = 0) {
  const propia = mermaDePerfume(p, ventas, consignados);
  return propia === null ? { merma: Number(general) || 0, propia: false } : { merma: propia, propia: true };
}

/**
 * Los ml que en realidad ya se fueron de una botella: lo registrado más la
 * merma (sin pasarse del tamaño). Una botella medida a mano (ajuste) o cerrada
 * con un "Resto" se queda como está.
 */
export function usadoConMerma({ usado, tamano, cerrada = false, ajustada = false }, merma) {
  const m = Math.min(MERMA_MAX, Math.max(0, Number(merma) || 0));
  if (cerrada || ajustada || !m) return usado;
  return Math.min(tamano, usado / (1 - m));
}
