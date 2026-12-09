import {
  TEMPORADAS, datosTemporada, textosFranja, textosJuego, fechasSugeridas, varianteModal, temporadaVigente, VARIANTES_MODAL,
} from '../assets/js/temporada.js';
import { DECO_NAVIDAD, copo, esfera } from '../assets/js/deco-navidad.js';

describe('temporadas', () => {
  test('hay Halloween y Navidad, cada una con sus 3 diseños', () => {
    expect(Object.keys(TEMPORADAS)).toEqual(['halloween', 'navidad']);
    expect(TEMPORADAS.navidad.variantes).toEqual(['nieve', 'esferas', 'regalo']);
    expect(VARIANTES_MODAL).toEqual(['calabaza', 'telarana', 'muertos']);
  });
  test('una temporada desconocida usa lo de Halloween con su propio nombre', () => {
    const d = datosTemporada('pascua');
    expect(d.nombre).toBe('Pascua');
    expect(d.titulo).toBe('Especial Pascua');
    expect(d.variantes).toEqual(TEMPORADAS.halloween.variantes);
  });
  test('el diseño del modal sale de los de la temporada y siempre es el mismo', () => {
    const v = TEMPORADAS.navidad.variantes;
    expect(v).toContain(varianteModal('abc', v));
    expect(varianteModal('abc', v)).toBe(varianteModal('abc', v));
    const vistos = new Set(Array.from({ length: 30 }, (_, i) => varianteModal('perfume-' + i, v)));
    expect(vistos.size).toBe(3);
  });
});

describe('textos', () => {
  test('franja: lo escrito en Ajustes manda; vacío, el de siempre', () => {
    expect(textosFranja({ id: 'navidad' })).toEqual({ titulo: 'Especial Navidad', texto: TEMPORADAS.navidad.texto });
    expect(textosFranja({ id: 'navidad', titulo: '  Navidad Fito  ', texto: 'Pide antes del 20' }))
      .toEqual({ titulo: 'Navidad Fito', texto: 'Pide antes del 20' });
  });
  test('el juego del paquete con sorpresa, con sus números', () => {
    const n = textosJuego('navidad', 3);
    expect(n.elegir.nombre).toBe('Tú eliges');
    expect(n.elegir.detalle).toBe('Escoges los 3');
    expect(n.sorpresa.detalle).toBe('Escoges 2 y el último es regalo sorpresa');
    const h = textosJuego('halloween', 4);
    expect([h.elegir.nombre, h.sorpresa.nombre]).toEqual(['Trato', 'Truco']);
    expect(h.sorpresa.detalle).toBe('Eliges 3 y el último es sorpresa');
  });
});

describe('fechas de siempre', () => {
  test('Navidad cruza de año: 1 de diciembre al 7 de enero', () => {
    expect(fechasSugeridas('navidad', '2026-12-09')).toEqual({ inicio: '2026-12-01', fin: '2027-01-07' });
    expect(fechasSugeridas('navidad', '2026-11-20')).toEqual({ inicio: '2026-12-01', fin: '2027-01-07' });
    // En enero todavía es la del año que empezó
    expect(fechasSugeridas('navidad', '2027-01-03')).toEqual({ inicio: '2026-12-01', fin: '2027-01-07' });
    expect(fechasSugeridas('navidad', '2027-01-07')).toEqual({ inicio: '2027-12-01', fin: '2028-01-07' });
  });
  test('Halloween ya pasada: la del año que sigue', () => {
    expect(fechasSugeridas('halloween', '2026-12-09')).toEqual({ inicio: '2027-10-16', fin: '2027-11-03' });
    expect(fechasSugeridas('halloween', '2026-10-20')).toEqual({ inicio: '2026-10-16', fin: '2026-11-03' });
  });
  test('con esas fechas, la temporada está vigente hoy y se apaga sola el 7 de enero', () => {
    const t = { id: 'navidad', activa: true, ...fechasSugeridas('navidad', '2026-12-09') };
    expect(temporadaVigente({ temporada: t }, '2026-12-24').id).toBe('navidad');
    expect(temporadaVigente({ temporada: t }, '2027-01-06')).not.toBeNull();
    expect(temporadaVigente({ temporada: t }, '2027-01-07')).toBeNull();
  });
});

describe('dibujos de Navidad', () => {
  test('copo de 6 brazos y esfera con su tono', () => {
    expect((copo().match(/M12 12L/g) || []).length).toBe(6);
    expect(esfera('x', 'verde')).toContain('esfera-verde');
  });
  test('cada lugar trae lo suyo; la pantalla lleva la esfera del scroll', () => {
    expect(Object.keys(DECO_NAVIDAD)).toEqual(['inicio', 'pantalla', 'modal', 'carritoVacio']);
    expect(DECO_NAVIDAD.pantalla).toContain('class="dp-scroll"');
    expect(DECO_NAVIDAD.pantalla).toContain('class="dp-hilo"');
    expect((DECO_NAVIDAD.pantalla.match(/dn-cae n\d+/g) || []).length).toBe(12);
    ['md-copo', 'md-esfera', 'md-liston', 'md-mono'].forEach(c => expect(DECO_NAVIDAD.modal).toContain(c));
  });
});
