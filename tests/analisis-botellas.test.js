import { analizarBotellas, salidasDePerfume, hayHallazgos, lotesConFechas, tolerancia } from '../assets/js/analisis-botellas.js';

const d = (mes, dia) => new Date(2026, mes - 1, dia, 13, 0).getTime();
const dia0 = (mes, dia) => new Date(2026, mes - 1, dia).getTime();
let n = 0;
const venta = (fecha, loteId, talla = '10', extra = {}) => ({ id: 'v' + (++n), perfumeId: 'p1', talla, cantidad: 1, creadoEn: fecha, loteId, ...extra });
const perfume = (lotes, loteActivo) => ({ id: 'p1', lotes, loteActivo });
const L = (id, mes, dia, tamano = 100) => ({ id, fecha: dia0(mes, dia), tamano, costo: 500 });
const movs = a => a.movimientos.map(m => `${m.ventaId}:${m.de}>${m.a}:${m.motivo}`);

describe('salidas de un perfume', () => {
  test('sueltas, paquetes y Resto; sin canceladas ni botella sellada', () => {
    const p = perfume([L('b1', 8, 1)], 'b1');
    const s = salidasDePerfume(p, [
      venta(d(8, 3), 'b1', '5'),
      venta(d(8, 2), 'b1', 'Resto'),
      venta(d(8, 4), 'b1', 'Completo'),
      venta(d(8, 5), 'b1', '10', { estado: 'cancelada' }),
      { id: 'pq', talla: 'Paquete 3', cantidad: 2, creadoEn: d(8, 6), paqueteItems: [{ id: 'otro' }, { id: 'p1', loteId: 'b1' }] },
    ]);
    expect(s.map(x => [x.ml, x.resto, x.item])).toEqual([[0, true, null], [5, false, null], [6, false, 1]]);
  });
});

describe('análisis de botellas', () => {
  test('todo en orden: nada que mover', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b2');
    const a = analizarBotellas(p, [venta(d(8, 10), 'b1'), venta(d(9, 5), 'b2')]);
    expect(hayHallazgos(a)).toBe(false);
    expect(a.botellas.map(b => [b.n, b.despues])).toEqual([[1, 10], [2, 10]]);
  });

  test('botella nueva registrada tarde: lo de después de su fecha que quedó en la vieja pasa a la nueva', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b2');
    const v1 = venta(d(8, 20), 'b1'); const v2 = venta(d(9, 10), 'b1'); const v3 = venta(d(9, 20), 'b1', 'Resto');
    const a = analizarBotellas(p, [v1, v2, v3]);
    expect(movs(a)).toEqual([`${v2.id}:b1>b2:vieja`]);   // el Resto no se mueve
  });

  test('fecha imposible: días viejos anotados en la botella nueva regresan a la que había', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 10, 10)], 'b2');
    const v1 = venta(d(10, 3), 'b2'); const v2 = venta(d(10, 12), 'b2');
    const a = analizarBotellas(p, [v1, v2]);
    expect(movs(a)).toEqual([`${v1.id}:b2>b1:fecha`]);
  });

  test('botella que se pasa de sus ml: lo que sobra va a la siguiente y se propone su fecha real', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 10, 1)], 'b2');
    // 12 ventas de 10 ml en la #1 (120 ml de 100): las 2 últimas van a la #2, que en realidad empezó el 20 sep
    const vs = Array.from({ length: 12 }, (_, i) => venta(d(9, 9 + i), 'b1'));
    const a = analizarBotellas(p, vs);
    expect(a.movimientos.map(m => m.ventaId)).toEqual([vs[10].id, vs[11].id]);
    expect(a.movimientos.every(m => m.motivo === 'capacidad' && m.a === 'b2')).toBe(true);
    expect(a.fechas).toEqual([{ loteId: 'b2', de: dia0(10, 1), a: dia0(9, 19) }]);
    const [b1, b2] = a.botellas;
    expect([b1.antes, b1.despues, b1.pasada, b2.despues]).toEqual([120, 100, false, 20]);
  });

  test('un poquito de más (tolerancia) no cuenta', () => {
    expect(tolerancia(100)).toBe(3);
    const p = perfume([L('b1', 8, 1), L('b2', 10, 1)], 'b2');
    const vs = [...Array.from({ length: 10 }, (_, i) => venta(d(9, 1 + i), 'b1')), venta(d(9, 15), 'b1', '2')];
    expect(analizarBotellas(p, vs).movimientos).toEqual([]);
  });

  test('sin botella siguiente: aviso de que falta registrar una, sin mover', () => {
    const p = perfume([L('b1', 8, 1)], 'b1');
    const vs = Array.from({ length: 12 }, (_, i) => venta(d(9, 1 + i), 'b1'));
    const a = analizarBotellas(p, vs);
    expect(a.movimientos).toEqual([]);
    expect(a.avisos).toEqual([{ tipo: 'faltaBotella', ml: 20, desde: vs[10].creadoEn, hasta: vs[11].creadoEn }]);
    expect(a.botellas[0].pasada).toBe(true);
  });

  test('después de venderle el Resto, la botella ya no da más', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b1');
    const r = venta(d(9, 5), 'b1', 'Resto'); const v = venta(d(9, 8), 'b1');
    const a = analizarBotellas(p, [venta(d(8, 10), 'b1'), r, v]);
    expect(movs(a)).toEqual([`${v.id}:b1>b2:capacidad`]);
    expect(a.activa).toEqual({ de: 'b1', a: 'b2' });   // lo último salió de la #2: esa es la que usas
  });

  test('con 3 botellas: lo del tiempo de la #2 que quedó en la #1 va a la #2, no a la activa', () => {
    const p = perfume([L('b1', 7, 1), L('b2', 8, 1), L('b3', 9, 1)], 'b3');
    const v = venta(d(8, 15), 'b1');
    const a = analizarBotellas(p, [v, venta(d(9, 5), 'b3')]);
    expect(movs(a)).toEqual([`${v.id}:b1>b2:vieja`]);
  });

  test('botella de reserva (después de la activa): no se le pasa nada mientras no se use', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b1');
    const a = analizarBotellas(p, [venta(d(9, 10), 'b1'), venta(d(9, 20), 'b1')]);
    expect(hayHallazgos(a)).toBe(false);
  });

  test('paquetes: se mueve el perfume dentro del paquete', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b2');
    const pq = { id: 'pq1', talla: 'Paquete 5', cantidad: 1, creadoEn: d(9, 10), paqueteItems: [{ id: 'x' }, { id: 'p1', loteId: 'b1' }] };
    const a = analizarBotellas(p, [pq]);
    expect(a.movimientos).toEqual([{ ventaId: 'pq1', item: 1, de: 'b1', a: 'b2', fecha: d(9, 10), ml: 5, motivo: 'vieja' }]);
  });

  test('ventas sin fecha no se mueven; perfume sin botellas no se analiza', () => {
    const p = perfume([L('b1', 8, 1), L('b2', 9, 1)], 'b2');
    expect(analizarBotellas(p, [venta(0, 'b1')]).movimientos).toEqual([]);
    expect(analizarBotellas({ id: 'p1' }, [])).toBeNull();
  });

  test('las fechas corregidas se guardan en su botella', () => {
    const lotes = [L('b1', 8, 1), L('b2', 10, 1)];
    expect(lotesConFechas(lotes, [{ loteId: 'b2', de: 0, a: dia0(9, 19) }]).map(l => l.fecha)).toEqual([dia0(8, 1), dia0(9, 19)]);
  });
});
