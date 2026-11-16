/**
 * Pruebas del módulo real assets/js/lotes.js
 *
 * A diferencia de otros tests que replican la lógica, estos importan el módulo
 * que usa la app, así que una regresión en el código real rompe el test.
 */

import { resolveLoteId, ventasDeLote, esResto, loteParaVenta, ventasEnBotellaVieja, aplicarMovimientos, alAgregarBotella } from '../assets/js/lotes.js';

describe('resolveLoteId', () => {
  const unLote = [{ id: 'lote-1716854400000' }];
  const dosLotes = [{ id: 'lote-A' }, { id: 'lote-B' }];

  test('sin lotes devuelve null', () => {
    expect(resolveLoteId([], 'lote-A')).toBeNull();
    expect(resolveLoteId(undefined, 'lote-A')).toBeNull();
  });

  test('con un solo lote, cualquier venta cae en ese lote', () => {
    expect(resolveLoteId(unLote, 'lote-1716854400000')).toBe('lote-1716854400000');
    expect(resolveLoteId(unLote, 'lote-1')).toBe('lote-1716854400000');
    expect(resolveLoteId(unLote, undefined)).toBe('lote-1716854400000');
  });

  test('con varios lotes respeta el loteId cuando existe', () => {
    expect(resolveLoteId(dosLotes, 'lote-B')).toBe('lote-B');
  });

  test('con varios lotes, venta sin loteId cae al primero', () => {
    expect(resolveLoteId(dosLotes, undefined)).toBe('lote-A');
    expect(resolveLoteId(dosLotes, '')).toBe('lote-A');
  });

  test('con varios lotes, loteId huérfano cae al primero', () => {
    expect(resolveLoteId(dosLotes, 'lote-1')).toBe('lote-A');
    expect(resolveLoteId(dosLotes, 'lote-borrado-999')).toBe('lote-A');
  });
});

describe('esResto', () => {
  test.each(['Resto', 'resto', 'Resto ml', '  RESTO  '])('reconoce "%s"', (t) => {
    expect(esResto(t)).toBe(true);
  });

  test.each(['5', '10', 'Completo', 'Paquete 5', '', undefined])('rechaza "%s"', (t) => {
    expect(esResto(t)).toBe(false);
  });
});

describe('ventasDeLote', () => {
  test('ninguna venta se pierde ni se cuenta dos veces', () => {
    const lotes = [{ id: 'lote-A' }, { id: 'lote-B' }];
    const ventas = [
      { talla: '5', loteId: 'lote-A' },
      { talla: '5', loteId: 'lote-B' },
      { talla: '5', loteId: 'lote-1' },
      { talla: '5' },
    ];

    const enA = ventasDeLote(ventas, lotes, 'lote-A');
    const enB = ventasDeLote(ventas, lotes, 'lote-B');

    expect(enA).toHaveLength(3);
    expect(enB).toHaveLength(1);
    expect(enA.length + enB.length).toBe(ventas.length);
  });

  test('Rome Pour Homme: un lote con venta de Resto suma todas sus ventas', () => {
    const lotes = [{ id: 'lote-1716854400000', costo: 500, tamano: 100 }];
    const ventas = [
      { talla: '5', precio: 80, loteId: 'lote-1' },
      { talla: '5', precio: 80, loteId: '' },
      { talla: '5', precio: 90, loteId: 'lote-1716854400000' },
      { talla: '10', precio: 160 },
      { talla: 'Resto ml', precio: 400, loteId: 'lote-desconocido' },
    ];

    const hist = ventasDeLote(ventas, lotes, 'lote-1716854400000');
    expect(hist).toHaveLength(5);

    const ingreso = hist.reduce((s, v) => s + v.precio, 0);
    expect(ingreso).toBe(810);
    expect(hist.some(v => esResto(v.talla))).toBe(true);
  });

  test('Rome Extradose Femme: sin Resto, suma 25ml de ventas numéricas', () => {
    const lotes = [{ id: 'lote-X', costo: 500, tamano: 100 }];
    const ventas = [
      { talla: '5', precio: 80, cantidad: 1 },
      { talla: '5', precio: 80, cantidad: 1 },
      { talla: '5', precio: 90, cantidad: 1 },
      { talla: '10', precio: 160, cantidad: 1 },
    ];

    const hist = ventasDeLote(ventas, lotes, 'lote-X');
    const ml = hist.reduce((s, v) => s + parseFloat(v.talla) * (v.cantidad || 1), 0);
    const ingreso = hist.reduce((s, v) => s + v.precio, 0);

    expect(ml).toBe(25);
    expect(ingreso).toBe(410);
    expect(hist.some(v => esResto(v.talla))).toBe(false);
  });
});

import { agregarBotella } from '../assets/js/lotes.js';

describe('agregarBotella', () => {
  const F = 1_760_000_000_000;

  test('agrega la botella como activa y quita el agotado', () => {
    const r = agregarBotella(
      { lotes: [{ id: 'lote-1', fecha: 1, costo: 900, tamano: 100 }], loteActivo: 'lote-1', estadoStock: 'agotado' },
      { costo: 1100, tamano: 100, fecha: F });
    expect(r.lotes).toHaveLength(2);
    expect(r.loteActivo).toBe('lote-' + F);
    expect(r.lotes[1]).toEqual({ id: 'lote-' + F, fecha: F, costo: 1100, tamano: 100 });
    expect(r.estadoStock).toBe('normal');
  });

  test('no muta los lotes originales', () => {
    const orig = [{ id: 'lote-1', costo: 1 }];
    agregarBotella({ lotes: orig }, { costo: 5, tamano: 50, fecha: F });
    expect(orig).toHaveLength(1);
  });

  test('conserva la botella vieja de perfumes sin lotes', () => {
    const r = agregarBotella({ costoBotella: 800, tamanoBotella: 100, creadoEn: 5 }, { costo: 950, tamano: 100, fecha: F });
    expect(r.lotes.map(l => l.costo)).toEqual([800, 950]);
    expect(r.lotes[0].id).toBe('lote-5');
  });

  test('perfume sin historial: primer lote', () => {
    const r = agregarBotella({}, { costo: '700', tamano: '60', fecha: F });
    expect(r.lotes).toEqual([{ id: 'lote-' + F, fecha: F, costo: 700, tamano: 60 }]);
  });

  test('no repite id si ya existe uno igual', () => {
    const r = agregarBotella({ lotes: [{ id: 'lote-' + F }] }, { costo: 1, tamano: 1, fecha: F });
    expect(new Set(r.lotes.map(l => l.id)).size).toBe(2);
  });
});

describe('loteParaVenta: manda la botella marcada', () => {
  const dia = (m, d, h = 12) => new Date(2026, m - 1, d, h).getTime();
  const hawas = {
    loteActivo: 'b5',
    lotes: [
      { id: 'b3', fecha: dia(8, 1) }, { id: 'b4', fecha: dia(8, 23) },
      { id: 'b5', fecha: '2026-09-20' }, { id: 'b6', fecha: dia(10, 1) },
    ],
  };
  test('la 5ta marcada desde el 20 de sep: lo vendido el 25 sale de la 5ta', () => {
    expect(loteParaVenta(hawas, dia(9, 25))).toBe('b5');
  });
  test('aunque haya una botella más nueva guardada (de reserva)', () => {
    expect(loteParaVenta(hawas, dia(10, 5))).toBe('b5');
  });
  test('el mismo día que se compró, aunque sea más temprano', () => {
    expect(loteParaVenta(hawas, dia(9, 20, 8))).toBe('b5');
  });
  test('un día viejo registrado tarde sale de la botella de ese momento', () => {
    expect(loteParaVenta(hawas, dia(8, 10))).toBe('b3');
    expect(loteParaVenta(hawas, dia(9, 1))).toBe('b4');
  });
  test('sin fecha: la marcada; sin marcada: la más nueva; sin botellas: la marcada o lote-1', () => {
    expect(loteParaVenta(hawas, null)).toBe('b5');
    expect(loteParaVenta({ lotes: hawas.lotes }, null)).toBe('b6');
    expect(loteParaVenta({ loteActivo: 'x' }, dia(9, 1))).toBe('x');
    expect(loteParaVenta(null, 0)).toBe('lote-1');
  });
});

describe('ventasEnBotellaVieja (botella registrada tarde)', () => {
  const dia = (m, d, h = 12) => new Date(2026, m - 1, d, h).getTime();
  // Jaguar: botella #1 de mayo; la #2 se abrió el 12 de septiembre pero se
  // registró en noviembre, así que todo lo de sep→nov quedó en la #1.
  const jaguar = {
    id: 'jag', loteActivo: 'j2',
    lotes: [{ id: 'j1', fecha: dia(5, 1), tamano: 100 }, { id: 'j2', fecha: '2026-09-12', tamano: 100 }],
  };
  const v = (id, fecha, extra = {}) => ({ id, perfumeId: 'jag', talla: '10', cantidad: 1, estado: 'pagada', loteId: 'j1', creadoEn: fecha, ...extra });
  const ventas = [
    v('ago', dia(8, 20)),                                   // antes de la #2: se queda
    v('sep', dia(9, 12, 9)),                                // el mismo día que la #2 (temprano): se mueve
    v('oct', dia(10, 3)),                                   // se mueve
    v('resto', dia(10, 9), { talla: 'Resto' }),             // el resto de la #1: se queda
    v('sellada', dia(10, 10), { talla: 'Completo' }),       // botella sellada: no es de ninguna
    v('ya', dia(10, 11), { loteId: 'j2' }),                 // ya está bien
    v('cancel', dia(10, 12), { estado: 'cancelada' }),       // cancelada: no cuenta
    v('otro', dia(10, 13), { perfumeId: 'otro' }),           // otro perfume
    { id: 'paq', talla: '5', cantidad: 1, creadoEn: dia(11, 1), loteId: '',
      paqueteItems: [{ id: 'otro', loteId: 'x' }, { id: 'jag', loteId: 'j1' }] },
  ];

  test('desde el día de la botella en uso, lo que quedó en la vieja', () => {
    const m = ventasEnBotellaVieja(jaguar, ventas);
    expect(m.map(x => `${x.ventaId}:${x.item}:${x.de}>${x.a}`)).toEqual(['sep:null:j1>j2', 'oct:null:j1>j2', 'paq:1:j1>j2']);
  });
  test('ventas viejas sin botella guardada cuentan como de la primera', () => {
    const m = ventasEnBotellaVieja(jaguar, [v('vieja', dia(10, 1), { loteId: '' })]);
    expect(m).toEqual([{ ventaId: 'vieja', item: null, de: 'j1', a: 'j2', fecha: dia(10, 1) }]);
  });
  test('nunca de una botella más nueva a una más vieja', () => {
    const reserva = { ...jaguar, loteActivo: 'j1' };   // la #2 es de reserva
    expect(ventasEnBotellaVieja(reserva, ventas)).toEqual([]);
  });
  test('con una sola botella, o sin perfume, no hay nada que mover', () => {
    expect(ventasEnBotellaVieja({ id: 'jag', lotes: [jaguar.lotes[0]] }, ventas)).toEqual([]);
    expect(ventasEnBotellaVieja(null, ventas)).toEqual([]);
  });

  test('aplicarMovimientos: copias corregidas y lo que hay que guardar', () => {
    const m = ventasEnBotellaVieja(jaguar, ventas);
    const { ventas: corregidas, cambios } = aplicarMovimientos(ventas, m);
    expect(cambios.get('oct')).toEqual({ loteId: 'j2' });
    expect(cambios.get('paq')).toEqual({ paqueteItems: [{ id: 'otro', loteId: 'x' }, { id: 'jag', loteId: 'j2' }] });
    expect(cambios.has('ago')).toBe(false);
    expect(corregidas.find(x => x.id === 'oct').loteId).toBe('j2');
    // Las originales no se tocan; las que no cambian son las mismas.
    expect(ventas.find(x => x.id === 'oct').loteId).toBe('j1');
    expect(ventas[0]).toBe(corregidas[0]);
    expect(ventas.find(x => x.id === 'paq').paqueteItems[1].loteId).toBe('j1');
  });
});

describe('alAgregarBotella', () => {
  test('el perfume vuelve a estar disponible', () => {
    expect(alAgregarBotella({ estado: 'agotado', activa: 'b1' }).estado).toBe('normal');
    expect(alAgregarBotella({ estado: 'por_acabarse', activa: 'b1' }).estado).toBe('normal');
  });
  test('si estaba agotado o no había botella en uso, la nueva pasa a usarse', () => {
    expect(alAgregarBotella({ estado: 'agotado', activa: 'b1' }).usarNueva).toBe(true);
    expect(alAgregarBotella({ estado: 'normal', activa: null }).usarNueva).toBe(true);
  });
  test('si la actual sigue, la nueva queda de reserva', () => {
    expect(alAgregarBotella({ estado: 'por_acabarse', activa: 'b1' }).usarNueva).toBe(false);
    expect(alAgregarBotella({ estado: 'normal', activa: 'b1' }).usarNueva).toBe(false);
  });
});
