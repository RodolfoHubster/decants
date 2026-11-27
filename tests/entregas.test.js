import {
  PAGOS, ZONAS_INICIALES, listaColonias, configEntrega, entregaDe, textoCosto, nuevaZonaId, guardableEntrega,
} from '../assets/js/entregas.js';

describe('entregas', () => {
  test('colonias desde lo que escribes: comas o renglones, sin repetir', () => {
    expect(listaColonias('Santa Fe, cedros\nOtay ;  Santa fe,,')).toEqual(['Santa Fe', 'cedros', 'Otay']);
    expect(listaColonias('')).toEqual([]);
  });

  test('sin configurar: las zonas iniciales y las 4 formas de pago', () => {
    const cfg = configEntrega(undefined);
    expect(cfg.zonas.map(z => z.id)).toEqual(['cerca', 'retirado']);
    expect(cfg.zonas[0].costo).toBe(0);
    expect(cfg.zonas[0].colonias).toContain('Santa Fe');
    expect(cfg.pagos.map(p => p.id)).toEqual(['transferencia', 'tarjeta', 'efectivo', 'oxxo']);
    // no comparte arreglos con la constante (editar no la cambia)
    cfg.zonas[0].colonias.push('X');
    expect(ZONAS_INICIALES[0].colonias).not.toContain('X');
  });

  test('lo guardado manda; costo vacío = según la colonia', () => {
    const cfg = configEntrega({
      zonas: [{ id: 'z1', nombre: ' Centro ', costo: '50', colonias: ['Centro', 'Zona Río'] }, { id: 'z2', costo: '' }, { nombre: 'sin id' }],
      notasPago: { tarjeta: 'con costo extra' },
    });
    expect(cfg.zonas).toEqual([
      { id: 'z1', nombre: 'Centro', costo: 50, colonias: ['Centro', 'Zona Río'] },
      { id: 'z2', nombre: 'Zona', costo: null, colonias: [] },
    ]);
    expect(cfg.pagos.find(p => p.id === 'tarjeta').nota).toBe('con costo extra');
    expect(cfg.pagos.find(p => p.id === 'oxxo').nota).toBe('');
  });

  test('cada botella: todo menos lo desmarcado (una zona nueva les llega a todas)', () => {
    const cfg = configEntrega(undefined);
    expect(entregaDe({}, cfg).zonas).toHaveLength(2);
    const r = entregaDe({ sinZonas: ['retirado'], sinPagos: ['oxxo', 'tarjeta'] }, cfg);
    expect(r.zonas.map(z => z.id)).toEqual(['cerca']);
    expect(r.pagos.map(p => p.id)).toEqual(['transferencia', 'efectivo']);
  });

  test('texto del costo', () => {
    expect(textoCosto(0)).toBe('Sin costo extra');
    expect(textoCosto(50)).toBe('+$50 de envío');
    expect(textoCosto(null)).toBe('Costo extra según la colonia');
  });

  test('id nuevo sin chocar', () => {
    expect(nuevaZonaId([{ id: 'cerca' }, { id: 'zona-3' }])).toBe('zona-4');
    expect(nuevaZonaId([])).toBe('zona-1');
  });

  test('lo que se guarda: limpio y con nota de cada pago', () => {
    const g = guardableEntrega([{ id: 'cerca', nombre: 'Cerca', costo: '', colonias: 'Verona, Santa Fe' }], { tarjeta: ' link ' });
    expect(g.zonas).toEqual([{ id: 'cerca', nombre: 'Cerca', costo: null, colonias: ['Verona', 'Santa Fe'] }]);
    expect(Object.keys(g.notasPago)).toEqual(PAGOS.map(p => p.id));
    expect(g.notasPago.tarjeta).toBe('link');
    expect(g.notasPago.transferencia).toBe('');
  });
});
