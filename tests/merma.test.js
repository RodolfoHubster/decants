import { botellasParaMerma, mermaDePerfume, mermaGeneral, mermaPara, usadoConMerma, MERMA_MAX } from '../assets/js/merma.js';

const venta = (lote, ml, extra = {}) => ({ perfumeId: 'hw', talla: '10', cantidad: ml / 10, estado: 'pagada', loteId: lote, ...extra });
// Hawas Ice: la #1 y la #2 ya se acabaron; la #3 está en uso.
const hawas = {
  id: 'hw', loteActivo: 'h3',
  lotes: [{ id: 'h1', tamano: 100 }, { id: 'h2', tamano: 100 }, { id: 'h3', tamano: 100 }],
};

describe('merma', () => {
  test('se aprende de las botellas terminadas: 80 y 90 ml registrados de 100 → 15%', () => {
    const ventas = [venta('h1', 80), venta('h2', 90), venta('h3', 30)];
    expect(botellasParaMerma(hawas, ventas)).toEqual([{ tamano: 100, usado: 80 }, { tamano: 100, usado: 90 }]);
    expect(mermaDePerfume(hawas, ventas)).toBeCloseTo(0.15);
  });
  test('una terminada que cerraste con "Ajústala" cuenta con lo vendido: el ajuste es su merma', () => {
    const p = { ...hawas, lotes: [{ id: 'h1', tamano: 100, mlAjuste: 20 }, { id: 'h2', tamano: 100 }, { id: 'h3', tamano: 100 }] };
    expect(botellasParaMerma(p, [venta('h1', 80), venta('h2', 30)])).toEqual([{ tamano: 100, usado: 80 }]);
  });
  test('no cuentan: la que está en uso, las cerradas con Resto y las de menos de la mitad', () => {
    const ventas = [venta('h1', 40), venta('h2', 30), venta('h3', 95)];
    expect(botellasParaMerma(hawas, ventas)).toEqual([]);
    expect(botellasParaMerma(hawas, [venta('h1', 70), venta('h1', 0, { talla: 'Resto' }), venta('h2', 85)])).toEqual([{ tamano: 100, usado: 85 }]);
    expect(mermaDePerfume(hawas, [])).toBeNull();
  });
  test('se topa: lo que falta de más ya no es merma sino ventas sin registrar', () => {
    expect(mermaDePerfume(hawas, [venta('h1', 50), venta('h2', 50)])).toBe(MERMA_MAX);
  });
  test('sin botellas propias usa la general', () => {
    const otro = { id: 'x', loteActivo: 'x1', lotes: [{ id: 'x1', tamano: 100 }] };
    const ventas = [venta('h1', 80), venta('h2', 90)];
    const general = mermaGeneral([hawas, otro], ventas);
    expect(general).toBeCloseTo(0.15);
    expect(mermaPara(otro, ventas, [], general)).toEqual({ merma: general, propia: false });
    expect(mermaPara(hawas, ventas, [], 0.3)).toEqual({ merma: expect.any(Number), propia: true });
    expect(mermaGeneral([], [])).toBe(0);
  });
  test('usadoConMerma: 60 ml con 20% son 75; medida a mano o cerrada, como está', () => {
    expect(usadoConMerma({ usado: 60, tamano: 100 }, 0.2)).toBeCloseTo(75);
    expect(usadoConMerma({ usado: 90, tamano: 100 }, 0.2)).toBe(100);
    expect(usadoConMerma({ usado: 60, tamano: 100, ajustada: true }, 0.2)).toBe(60);
    expect(usadoConMerma({ usado: 100, tamano: 100, cerrada: true }, 0.2)).toBe(100);
    expect(usadoConMerma({ usado: 60, tamano: 100 }, 0)).toBe(60);
  });
});
