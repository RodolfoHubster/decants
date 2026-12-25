import { crearVigia, ALTO_MINIMO } from '../assets/js/teclado.js';

describe('¿está abierto el teclado?', () => {
  test('se abre y avisa una sola vez cuando se esconde', () => {
    const v = crearVigia();
    expect(v.medir(390, 780)).toEqual({ abierto: false, cerro: false });
    expect(v.medir(390, 460)).toEqual({ abierto: true, cerro: false });
    expect(v.abierto).toBe(true);
    expect(v.medir(390, 780)).toEqual({ abierto: false, cerro: true });
    expect(v.medir(390, 780)).toEqual({ abierto: false, cerro: false });
  });

  test('la barra de direcciones no es el teclado', () => {
    const v = crearVigia();
    v.medir(390, 720);
    expect(v.medir(390, 776)).toEqual({ abierto: false, cerro: false });
    expect(v.medir(390, 776 - ALTO_MINIMO)).toEqual({ abierto: false, cerro: false });
  });

  test('girar el teléfono no se confunde con el teclado', () => {
    const v = crearVigia();
    v.medir(390, 780);
    expect(v.medir(780, 350)).toEqual({ abierto: false, cerro: false });
    expect(v.medir(780, 180).abierto).toBe(true);
  });
});
