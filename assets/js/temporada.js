/**
 * temporada.js — ¿Hay una temporada especial vigente en la tienda? Sin DOM.
 *
 * Se administra desde Ajustes → Temporada, que guarda en config/tienda:
 *   temporada: { id: 'halloween', activa: true, inicio: '2026-10-16', fin: '2026-11-03' }
 *
 * Vigente = interruptor encendido y hoy (hora de Tijuana) entre inicio y fin,
 * con `fin` EXCLUSIVO: el 3 de noviembre la tienda ya vuelve a verse normal,
 * sin que nadie tenga que apagar nada.
 */

export const ZONA_TIENDA = 'America/Tijuana';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Día de hoy en Tijuana como 'AAAA-MM-DD' (en-CA da justo ese formato). */
export function hoyEnTijuana(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_TIENDA, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ahora);
}

/**
 * @param {{temporada?:{id:string, activa:boolean, inicio:string, fin:string}}} config  config/tienda
 * @param {string|Date} [hoy]  'AAAA-MM-DD' o una fecha; por defecto, ahora en Tijuana.
 * @returns {{id:string, activa:true, inicio:string, fin:string}|null}
 */
export function temporadaVigente(config, hoy = new Date()) {
  const t = config && config.temporada;
  if (!t || t.activa !== true || !t.id) return null;
  if (!FECHA.test(t.inicio || '') || !FECHA.test(t.fin || '') || t.inicio >= t.fin) return null;
  const dia = typeof hoy === 'string' ? hoy : hoyEnTijuana(hoy);
  if (!FECHA.test(dia)) return null;
  // Las fechas AAAA-MM-DD se comparan bien como texto.
  return dia >= t.inicio && dia < t.fin ? { ...t } : null;
}

/**
 * Para probar en Live Server: `?temporada=halloween` la enciende, pero solo
 * en localhost / 127.0.0.1, nunca en el sitio real.
 */
export function temporadaSimulada(url) {
  try {
    const u = new URL(url);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null;
    const id = u.searchParams.get('temporada');
    return id ? { id, activa: true, inicio: '0000-01-01', fin: '9999-12-31', simulada: true } : null;
  } catch (e) {
    return null;
  }
}

/** Los paquetes de esa temporada, en el orden en que llegan. */
export function paquetesDeTemporada(items, idTemporada) {
  if (!idTemporada) return [];
  return (items || []).filter(p => p && p.tipo === 'paquete' && p.temporada === idTemporada);
}

/** Cuántos perfumes se eligen en un paquete personalizable: en Truco, uno menos (sorpresa). */
export function seleccionRequerida(paquete, modo) {
  const max = Number(paquete && paquete.maxSeleccion) || 3;
  return modo === 'truco' && max >= 2 ? max - 1 : max;
}

/** ¿Ese paquete ofrece Truco o Trato? Solo personalizables de temporada con 2 o más a elegir. */
export function ofreceTrucoOTrato(paquete, idTemporada) {
  return !!(paquete && idTemporada && paquete.tipo === 'paquete' && paquete.esPersonalizable
    && paquete.temporada === idTemporada && (Number(paquete.maxSeleccion) || 3) >= 2);
}

/**
 * Las temporadas que conoce la tienda. Cada una trae su decoración (CSS en
 * assets/css/temporada-<id>.css), sus textos y sus fechas de siempre; en
 * Ajustes se elige cuál, se prende y se pueden cambiar fechas y textos.
 *   juego: el paquete personalizable con "sorpresa" (en Halloween, Truco o Trato).
 *     {n} = cuántos se eligen, {m} = uno menos.
 */
export const TEMPORADAS = {
  halloween: {
    id: 'halloween', nombre: 'Halloween', icono: 'bi-moon-stars-fill',
    titulo: 'Especial Halloween y Día de Muertos',
    texto: 'Paquetes de temporada para la fiesta y para Día de Muertos.',
    variantes: ['calabaza', 'telarana', 'muertos'],
    juego: {
      titulo: 'Truco o Trato',
      elegir: { nombre: 'Trato', icono: 'bi-gift', detalle: 'Tú eliges los {n}' },
      sorpresa: { nombre: 'Truco', icono: 'bi-magic', detalle: 'Eliges {m} y el último es sorpresa' },
    },
    caja: { titulo: 'Perfume sorpresa de nuestro caldero', vacia: 'Por ahora el caldero está vacío.' },
    fechas: { inicio: '10-16', fin: '11-03' },
  },
  navidad: {
    id: 'navidad', nombre: 'Navidad', icono: 'bi-snow',
    titulo: 'Especial Navidad',
    texto: 'Paquetes para regalar (o regalarte) esta Navidad. Pide con tiempo para que llegue antes del 24.',
    variantes: ['nieve', 'esferas', 'regalo'],
    juego: {
      titulo: '¿Quién elige?',
      elegir: { nombre: 'Tú eliges', icono: 'bi-hand-index-thumb', detalle: 'Escoges los {n}' },
      sorpresa: { nombre: 'Santa elige', icono: 'bi-gift', detalle: 'Escoges {m} y el último es regalo sorpresa' },
    },
    caja: { titulo: 'Perfume sorpresa del costal de Santa', vacia: 'Por ahora el costal está vacío.' },
    fechas: { inicio: '12-01', fin: '01-07' },
  },
};

/** Los datos de una temporada; una que no está en la lista toma los de Halloween con su nombre. */
export function datosTemporada(id) {
  if (TEMPORADAS[id]) return TEMPORADAS[id];
  const nombre = String(id || '').replace(/^./, c => c.toUpperCase());
  return { ...TEMPORADAS.halloween, id: String(id || ''), nombre, titulo: `Especial ${nombre}`, texto: '' };
}

/** Título y texto de la franja: los que escribiste en Ajustes o los de siempre. */
export function textosFranja(t) {
  const d = datosTemporada(t && t.id);
  const titulo = String((t && t.titulo) || '').trim() || d.titulo;
  const texto = String((t && t.texto) || '').trim() || d.texto;
  return { titulo, texto };
}

/** Los dos botones del juego de un paquete personalizable, con sus textos para `maxSel`. */
export function textosJuego(idTemporada, maxSel = 3) {
  const j = datosTemporada(idTemporada).juego;
  const n = Number(maxSel) || 3;
  const llenar = s => s.replace('{n}', n).replace('{m}', n - 1);
  return {
    titulo: j.titulo,
    elegir: { ...j.elegir, detalle: llenar(j.elegir.detalle) },
    sorpresa: { ...j.sorpresa, detalle: llenar(j.sorpresa.detalle) },
  };
}

/**
 * Fechas de siempre de una temporada para el año en curso, como 'AAAA-MM-DD'.
 * Si ya terminó este año, las del siguiente; si termina en enero, el fin es
 * del año que sigue (Navidad: 1 de diciembre al 7 de enero).
 */
export function fechasSugeridas(idTemporada, hoy = hoyEnTijuana()) {
  const { inicio, fin } = datosTemporada(idTemporada).fechas;
  const armar = anio => {
    const ini = `${anio}-${inicio}`;
    const f = `${fin < inicio ? anio + 1 : anio}-${fin}`;
    return { inicio: ini, fin: f };
  };
  const anio = Number(String(hoy).slice(0, 4));
  const r = armar(anio);
  if (r.fin > hoy) {
    // Navidad vista en enero: la temporada que sigue vigente es la que empezó el año pasado.
    const antes = armar(anio - 1);
    return antes.fin > hoy ? antes : r;
  }
  return armar(anio + 1);
}

/** Los 3 diseños del modal de Halloween (los de cada temporada: TEMPORADAS[id].variantes). */
export const VARIANTES_MODAL = TEMPORADAS.halloween.variantes;

/**
 * Diseño del modal para un producto: sale de su id, así cada perfume siempre
 * se abre con el mismo (no cambia cada vez que lo abres) y el catálogo queda
 * repartido entre los tres de la temporada.
 */
export function varianteModal(id, variantes = VARIANTES_MODAL) {
  const txt = String(id || '');
  let h = 0;
  for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) >>> 0;
  return variantes[h % variantes.length];
}

/**
 * Qué tanto bajó la arañita del scroll: 0 arriba, 1 al final de la página.
 */
export function progresoScroll(scrollY, altoPagina, altoVentana) {
  const recorrido = (Number(altoPagina) || 0) - (Number(altoVentana) || 0);
  if (!(recorrido > 0)) return 0;
  return Math.min(1, Math.max(0, (Number(scrollY) || 0) / recorrido));
}
