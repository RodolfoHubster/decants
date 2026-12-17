import {
  NIVELES_BASE, configDescuento, cuentaParaDescuento, descuentoDelCarrito,
  totalConDescuento, mensajeDescuento, resumenNiveles,
} from '../assets/js/descuento-cantidad.js';
import { buildWhatsAppURL } from '../assets/js/cart.js';

const decant = (id, size, price, qty = 1, extra = {}) => ({ key: `${id}-${size}`, id, nombre: id, marca: 'Armaf', size: String(size), price, qty, ...extra });

describe('configDescuento', () => {
  test('sin nada guardado: 3 → 5 %, 5 → 7 %, 10 → 10 %, encendido', () => {
    expect(configDescuento(null)).toEqual({ activo: true, niveles: NIVELES_BASE.map(n => ({ ...n })) });
  });
  test('apagado en Ajustes', () => {
    expect(configDescuento({ activo: false, niveles: NIVELES_BASE }).activo).toBe(false);
  });
  test('ordena, quita niveles inválidos y deja el último de cada cantidad', () => {
    const c = configDescuento({ niveles: [{ piezas: 10, pct: 12 }, { piezas: 1, pct: 3 }, { piezas: 4, pct: 0 }, { piezas: 3, pct: 5 }, { piezas: 3, pct: 6 }, { piezas: 6, pct: 80 }] });
    expect(c.niveles).toEqual([{ piezas: 3, pct: 6 }, { piezas: 10, pct: 12 }]);
  });
  test('sin niveles válidos queda apagado', () => {
    expect(configDescuento({ activo: true, niveles: [] }).activo).toBe(false);
  });
});

describe('cuentaParaDescuento', () => {
  test('decants sueltos y PRO cuentan', () => {
    expect(cuentaParaDescuento(decant('a', 5, 95))).toBe(true);
    expect(cuentaParaDescuento(decant('a', 10, 160, 1, { pro: true, color: 'oro' }))).toBe(true);
  });
  test('paquetes, sorpresa, combos armados y accesorios no', () => {
    expect(cuentaParaDescuento(decant('p', 5, 239, 1, { esPaquete: true }))).toBe(false);
    expect(cuentaParaDescuento(decant('s', 3, 59, 1, { esSorpresa: true, esPaquete: true }))).toBe(false);
    expect(cuentaParaDescuento(decant('c', 5, 239, 1, { customItems: [{ id: 'x' }] }))).toBe(false);
    expect(cuentaParaDescuento({ ...decant('acc', 1, 50), marca: 'Accesorios' })).toBe(false);
  });
});

describe('descuentoDelCarrito', () => {
  test('2 decants: todavía nada, falta 1 para el 5 %', () => {
    const d = descuentoDelCarrito([decant('a', 5, 100), decant('b', 5, 100)], null);
    expect(d).toMatchObject({ piezas: 2, pct: 0, monto: 0, nivel: null, siguiente: { piezas: 3, pct: 5, faltan: 1 } });
  });
  test('3 piezas (una con qty 2): 5 % sobre lo que suman', () => {
    const d = descuentoDelCarrito([decant('a', 5, 100, 2), decant('b', 10, 170)], null);
    expect(d).toMatchObject({ piezas: 3, base: 370, pct: 5, monto: 19, siguiente: { piezas: 5, faltan: 2 } });
  });
  test('los paquetes no suman piezas ni se descuentan', () => {
    const d = descuentoDelCarrito([decant('a', 5, 100, 2), decant('p', 5, 239, 1, { esPaquete: true })], null);
    expect(d).toMatchObject({ piezas: 2, base: 200, pct: 0, monto: 0 });
  });
  test('10 o más: el nivel más alto y sin siguiente', () => {
    const cart = [decant('a', 5, 100, 5), decant('b', 5, 100, 5), decant('c', 3, 70)];
    const d = descuentoDelCarrito(cart, null);
    expect(d).toMatchObject({ piezas: 11, pct: 10, monto: 107, siguiente: null });
  });
  test('apagado: nunca descuenta', () => {
    const d = descuentoDelCarrito([decant('a', 5, 100, 5)], { activo: false, niveles: NIVELES_BASE });
    expect(d).toMatchObject({ activo: false, monto: 0, siguiente: null });
  });
  test('totalConDescuento resta el monto', () => {
    expect(totalConDescuento(609, { monto: 19 })).toBe(590);
    expect(totalConDescuento(100, null)).toBe(100);
  });
});

describe('mensajeDescuento', () => {
  test('bolsa sin decants que cuenten: invita al primer nivel', () => {
    expect(mensajeDescuento(descuentoDelCarrito([], null))).toEqual({ texto: 'Llévate 3 decants y te descontamos 5%', avance: 0, logrado: false });
  });
  test('falta 1', () => {
    const m = mensajeDescuento(descuentoDelCarrito([decant('a', 5, 100, 2)], null));
    expect(m.texto).toBe('Agrega 1 decant más y te descontamos 5%');
    expect(m.avance).toBeCloseTo(2 / 3);
  });
  test('ya tiene un nivel: dice cuánto y cuánto le falta para el siguiente', () => {
    const m = mensajeDescuento(descuentoDelCarrito([decant('a', 5, 100, 4)], null));
    expect(m).toEqual({ texto: 'Ya tienes 5% de descuento. Agrega 1 decant más y sube a 7%', avance: 0.5, logrado: true });
  });
  test('en el más alto', () => {
    const m = mensajeDescuento(descuentoDelCarrito([decant('a', 5, 100, 5), decant('b', 5, 100, 5)], null));
    expect(m).toEqual({ texto: '¡Tienes el 10% de descuento, el más alto!', avance: 1, logrado: true });
  });
  test('apagado: nada', () => {
    expect(mensajeDescuento(descuentoDelCarrito([decant('a', 5, 100, 5)], { activo: false }))).toBeNull();
  });
});

test('resumenNiveles para la ficha', () => {
  expect(resumenNiveles(null)).toBe('3 decants −5% · 5 −7% · 10 −10%');
  expect(resumenNiveles({ activo: false })).toBe('');
});

describe('mensaje de WhatsApp con descuento', () => {
  const texto = url => decodeURIComponent(url.split('?text=')[1]);
  test('lleva subtotal, descuento y total descontado', () => {
    const cart = [decant('a', 5, 100, 2), decant('b', 10, 170)];
    const msg = texto(buildWhatsAppURL(cart, '520000000000', descuentoDelCarrito(cart, null)));
    expect(msg).toContain('Subtotal: $370 MXN');
    expect(msg).toContain('Descuento por llevar 3 decants (5%): -$19 MXN');
    expect(msg).toContain('*Total estimado: $351 MXN*');
  });
  test('sin descuento queda igual que antes', () => {
    const cart = [decant('a', 5, 100)];
    const msg = texto(buildWhatsAppURL(cart, '520000000000', descuentoDelCarrito(cart, null)));
    expect(msg).not.toContain('Subtotal');
    expect(msg).toContain('*Total estimado: $100 MXN*');
  });
});
