import {
  costoMlBotellas, relacionTipica, costoMlConfiable, decantsDelPaquete, analisisPaquete, precioSugerido,
} from '../assets/js/costo-paquetes.js';

const perfume = (id, lotes, p10, extra = {}) => ({
  id, nombre: id, lotes: lotes.map(([costo, tamano], i) => ({ id: `l${i}`, costo, tamano })),
  precios: { 3: Math.round(p10 * 0.42), 5: Math.round(p10 * 0.6), 10: p10 }, ...extra,
});

describe('costoMlBotellas', () => {
  test('promedio de las botellas', () => {
    expect(costoMlBotellas(perfume('a', [[400, 100], [500, 100]], 140)).cpm).toBeCloseTo(4.5);
  });
  test('una botella que se sale de las demás no entra', () => {
    const r = costoMlBotellas(perfume('a', [[400, 100], [420, 100], [50, 100]], 140));
    expect(r.cpm).toBeCloseTo(4.1);
    expect(r.ignoradas).toBe(1);
  });
  test('sin botellas con costo: 0', () => {
    expect(costoMlBotellas({ id: 'x' }).cpm).toBe(0);
  });
});

describe('costoMlConfiable', () => {
  test('normal: el de sus botellas', () => {
    expect(costoMlConfiable(perfume('a', [[450, 100]], 140), 3)).toMatchObject({ cpm: 4.5, fuente: 'botellas', motivo: '' });
  });
  test('demasiado barato para su precio: usa el típico de la tienda', () => {
    const c = costoMlConfiable(perfume('a', [[91, 100]], 160), 2.9);
    expect(c.fuente).toBe('estimado');
    expect(c.cpm).toBeCloseTo(160 / 29);
    expect(c.motivo).toMatch(/muy barato/);
  });
  test('sin botella: estimado por su precio', () => {
    expect(costoMlConfiable({ id: 'x', precios: { 10: 300 } }, 3)).toMatchObject({ cpm: 10, fuente: 'estimado' });
  });
});

test('relacionTipica: la mediana, sin los raros', () => {
  const pf = [
    perfume('a', [[400, 100]], 120), perfume('b', [[500, 100]], 150), perfume('c', [[300, 100]], 90),
    perfume('d', [[600, 100]], 180), perfume('e', [[1000, 100]], 300), perfume('raro', [[50, 100]], 160),
  ];
  expect(relacionTipica(pf)).toBeCloseTo(3);
  expect(relacionTipica([])).toBe(3);
});

describe('decantsDelPaquete', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  test('fijo: todos; personalizable: los que se eligen; sorpresa: 1', () => {
    expect(decantsDelPaquete({ items })).toBe(4);
    expect(decantsDelPaquete({ items, esPersonalizable: true, maxSeleccion: 3 })).toBe(3);
    expect(decantsDelPaquete({ items, esSorpresa: true })).toBe(1);
  });
});

describe('analisisPaquete', () => {
  const pf = [perfume('a', [[400, 100]], 140), perfume('b', [[600, 100]], 180), perfume('c', [[91, 100]], 160)];
  const porId = new Map(pf.map(p => [p.id, p]));
  const op = { botella: 10, etiqueta: 1, bolsa: 3 };

  test('costo, ganancia y descuento contra sueltos', () => {
    const a = analisisPaquete({ items: [{ id: 'a' }, { id: 'b' }], precios: { 5: 130, 10: 270 } }, porId, { costosOp: op, relacion: 3 });
    expect(a.n).toBe(2);
    const t5 = a.tallas.find(t => t.talla === '5');
    // 2 × (5 ml × $5 promedio + $11) + $3 de bolsa = $75
    expect(t5).toMatchObject({ precio: 130, costo: 75, ganancia: 55, margen: 42, sueltos: 192 });
    expect(t5.descuentoPct).toBe(32);
    expect(a.tallas.map(t => t.talla)).toEqual(['5', '10']);
  });
  test('avisa del costo estimado y no lo usa tal cual', () => {
    const a = analisisPaquete({ items: [{ id: 'c' }], precios: { 10: 200 } }, porId, { costosOp: op, relacion: 3 });
    expect(a.dudosos.map(d => d.nombre)).toEqual(['c']);
    expect(a.tallas[0].costo).toBe(Math.round(10 * (160 / 30) + 11 + 3));
  });
  test('personalizable: peor caso con los más caros', () => {
    const a = analisisPaquete({ items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], esPersonalizable: true, maxSeleccion: 1, precios: { 10: 150 } }, porId, { costosOp: {}, relacion: 3 });
    const t = a.tallas[0];
    expect(t.costoPeor).toBe(60);
    expect(t.costo).toBeLessThan(t.costoPeor);
  });
  test('perfume que ya no existe: sin costo', () => {
    const a = analisisPaquete({ items: [{ id: 'zz', nombre: 'Borrado' }, { id: 'a' }], precios: { 5: 100 } }, porId, {});
    expect(a.sinCosto).toEqual(['Borrado']);
  });
});

test('precioSugerido: descuento sobre sueltos, sin bajar del margen, terminado en 9', () => {
  expect(precioSugerido({ sueltos: 300, costoPeor: 100 })).toBe(249);
  expect(precioSugerido({ sueltos: 300, costoPeor: 200 })).toBe(339);
  expect(precioSugerido({ sueltos: 244, costoPeor: 50 })).toBe(209);
});
