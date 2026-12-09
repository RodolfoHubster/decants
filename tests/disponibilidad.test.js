import {
  TALLAS_DECANT, disponibilidadDe, tallaEncendida, coloresDe, colorParaTalla, coloresConAlguno, conTalla, conColor,
} from '../assets/js/disponibilidad.js';
import { opcionesRapidas } from '../assets/js/compra-rapida.js';
import { preciosDe } from '../assets/js/compartir-perfume.js';
import { COLORES_PRO } from '../assets/js/pro.js';

const perfume = { nombre: 'Hawas Ice', marca: 'Rasasi', precios: { 2: 40, 3: 60, 5: 90, 10: 135, 30: 330 } };

describe('disponibilidad de tamaños', () => {
  test('el 30 ml ya es un tamaño de decant', () => {
    expect(TALLAS_DECANT).toEqual(['2', '3', '5', '10', '30']);
  });
  test('sin configurar, todo prendido', () => {
    const d = disponibilidadDe(undefined);
    TALLAS_DECANT.forEach(t => expect(tallaEncendida(d, t)).toBe(true));
    expect(coloresDe(d, '5')).toHaveLength(COLORES_PRO.length);
  });
  test('tallasApagadas y el disable2ml de antes', () => {
    const d = disponibilidadDe({ tallasApagadas: ['30'], disable2ml: true });
    expect(tallaEncendida(d, '30')).toBe(false);
    expect(tallaEncendida(d, 30)).toBe(false);
    expect(tallaEncendida(d, '2')).toBe(false);
    expect(tallaEncendida(d, '10')).toBe(true);
  });
  test('prender y apagar: lista ordenada y disable2ml al día', () => {
    let d = disponibilidadDe({ disable2ml: true });
    expect(conTalla(d, '30', false)).toEqual({ tallasApagadas: ['2', '30'], disable2ml: true });
    expect(conTalla(d, '2', true)).toEqual({ tallasApagadas: [], disable2ml: false });
    d = disponibilidadDe({ tallasApagadas: ['10'] });
    expect(conTalla(d, '3', false).tallasApagadas).toEqual(['3', '10']);
  });
});

describe('colores PRO por tamaño', () => {
  const d = disponibilidadDe({ proApagados: { 5: ['rosa', 'rojo'], 10: COLORES_PRO.map(c => c.id) } });
  test('cada tamaño con sus colores', () => {
    expect(coloresDe(d, '5').map(c => c.id)).not.toContain('rosa');
    expect(coloresDe(d, '5')).toHaveLength(COLORES_PRO.length - 2);
    expect(coloresDe(d, '10')).toHaveLength(0);
  });
  test('el color elegido se cambia si se acabó', () => {
    expect(colorParaTalla(d, '5', 'dorado')).toBe('dorado');
    expect(colorParaTalla(d, '5', 'rosa')).toBe('negro');
    expect(colorParaTalla(d, '10', 'negro')).toBeNull();
  });
  test('para la explicación: los que hay en algún tamaño', () => {
    expect(coloresConAlguno(d).map(c => c.id)).not.toContain('rosa');
    expect(coloresConAlguno(disponibilidadDe({}))).toHaveLength(COLORES_PRO.length);
  });
  test('prender y apagar un color, en el orden de siempre', () => {
    expect(conColor(d, '5', 'negro', false)).toEqual(['negro', 'rosa', 'rojo']);
    expect(conColor(d, '5', 'rosa', true)).toEqual(['rojo']);
  });
});

describe('la tienda y el texto de precios respetan lo apagado', () => {
  const tienda = { tallasApagadas: ['30'], proApagados: { 10: COLORES_PRO.map(c => c.id) } };
  const d = disponibilidadDe(tienda);
  test('tarjeta: sin el 30 ml apagado y sin PRO de 10 ml (sin colores)', () => {
    const ops = opcionesRapidas(perfume, {
      permitida: k => tallaEncendida(d, k), proExtra: 15, hayColor: t => coloresDe(d, t).length > 0,
    });
    expect(ops.filter(o => !o.pro).map(o => o.size)).toEqual(['2', '3', '5', '10']);
    expect(ops.filter(o => o.pro).map(o => o.size)).toEqual(['5']);
  });
  test('con todo prendido sale el 30 ml', () => {
    const ops = opcionesRapidas(perfume, { proExtra: 15 });
    expect(ops.filter(o => !o.pro).map(o => o.size)).toEqual(['2', '3', '5', '10', '30']);
  });
  test('copiar precios: sin lo apagado', () => {
    const r = preciosDe(perfume, { proExtra: 15, ...tienda });
    expect(r.tallas.map(t => t.ml)).toEqual(['2', '3', '5', '10']);
    expect(r.pro.tallas).toEqual(['5']);
    expect(preciosDe(perfume, { disable2ml: true }).tallas.map(t => t.ml)).toEqual(['3', '5', '10', '30']);
  });
});
