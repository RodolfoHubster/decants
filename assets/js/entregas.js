/**
 * entregas.js — Zonas de entrega y formas de pago de las botellas completas.
 * Sin DOM.
 *
 * Se configuran una vez (panel → Botellas Completas → "Entrega y pago") y se
 * guardan en `config/tienda.entregaCompletos`:
 *   { zonas: [{ id, nombre, costo, colonias: [] }], notasPago: { tarjeta: '…' } }
 * `costo`: 0 = sin costo extra; un número = lo que se cobra; null = "según la colonia".
 *
 * Cada botella trae todo marcado; lo que le desmarques se guarda como
 * excepción (`sinZonas`, `sinPagos`), así una zona nueva les llega a todas.
 */

/** Las formas de pago que aceptas. */
export const PAGOS = [
  { id: 'transferencia', nombre: 'Transferencia', icono: 'bi-bank', nota: '' },
  { id: 'tarjeta', nombre: 'Tarjeta', icono: 'bi-credit-card', nota: 'con link de pago' },
  { id: 'efectivo', nombre: 'Efectivo', icono: 'bi-cash-coin', nota: '' },
  { id: 'oxxo', nombre: 'OXXO', icono: 'bi-shop', nota: '' },
];

/** Las zonas con las que arranca, hasta que las acomodes en el panel. */
export const ZONAS_INICIALES = [
  { id: 'cerca', nombre: 'Zona cercana', costo: 0,
    colonias: ['Verona', 'Santa Fe', 'Cedros', 'Valparaíso', 'San Agustín', 'La Gloria'] },
  { id: 'retirado', nombre: 'Zona retirada', costo: null,
    colonias: ['El 2000', 'Natura', 'Mariano Matamoros', 'Otay'] },
];

/** "Santa Fe, Cedros\nOtay" → ['Santa Fe', 'Cedros', 'Otay'] (sin vacíos ni repetidos). */
export function listaColonias(texto) {
  const vistas = new Set();
  return String(texto || '').split(/[,;\n]/).map(c => c.trim().replace(/\s+/g, ' ')).filter(c => {
    const k = c.toLowerCase();
    if (!c || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

const costoValido = c => (c === null || c === undefined || c === '' || !(Number(c) >= 0) ? null : Math.round(Number(c)));

/** La configuración guardada, completa y limpia (o la inicial si aún no hay). */
export function configEntrega(raw) {
  const zonas = Array.isArray(raw?.zonas)
    ? raw.zonas.filter(z => z && z.id).map(z => ({
        id: String(z.id),
        nombre: String(z.nombre || '').trim() || 'Zona',
        costo: costoValido(z.costo),
        colonias: Array.isArray(z.colonias) ? listaColonias(z.colonias.join(',')) : listaColonias(z.colonias),
      }))
    : ZONAS_INICIALES.map(z => ({ ...z, colonias: [...z.colonias] }));
  const notas = raw?.notasPago || {};
  const pagos = PAGOS.map(p => ({ ...p, nota: typeof notas[p.id] === 'string' ? notas[p.id].trim() : p.nota }));
  return { zonas, pagos };
}

/** Lo que aplica a una botella: todo, menos lo que le desmarcaste. */
export function entregaDe(p, cfg) {
  const sinZonas = new Set(p?.sinZonas || []);
  const sinPagos = new Set(p?.sinPagos || []);
  return {
    zonas: cfg.zonas.filter(z => !sinZonas.has(z.id)),
    pagos: cfg.pagos.filter(x => !sinPagos.has(x.id)),
  };
}

/** Lo que se le dice al cliente del costo de una zona. */
export function textoCosto(costo) {
  if (costo === 0) return 'Sin costo extra';
  if (costo > 0) return `+$${Number(costo).toLocaleString('es-MX')} de envío`;
  return 'Costo extra según la colonia';
}

/** Un id que no choque con las zonas que ya hay. */
export function nuevaZonaId(zonas) {
  const usados = new Set((zonas || []).map(z => z.id));
  let n = (zonas || []).length + 1;
  while (usados.has(`zona-${n}`)) n++;
  return `zona-${n}`;
}

/** Lo que se guarda en config/tienda.entregaCompletos desde el editor. */
export function guardableEntrega(zonas, notasPago) {
  return {
    zonas: (zonas || []).map(z => ({
      id: z.id,
      nombre: String(z.nombre || '').trim() || 'Zona',
      costo: costoValido(z.costo),
      colonias: listaColonias(Array.isArray(z.colonias) ? z.colonias.join(',') : z.colonias),
    })),
    notasPago: Object.fromEntries(PAGOS.map(p => [p.id, String(notasPago?.[p.id] ?? p.nota).trim()])),
  };
}
