import {
  concentracionDe, longevidadDe, proyeccionDe, datosDesdeDecant, decantQueCoincide,
  tallasDe, completoVisible, resumenCompleto, mensajeBuscaCompleto,
} from '../assets/js/completo-decant.js';

const hawas = {
  id: 'h1', nombre: 'Hawas for him', marca: 'Rasasi', genero: 'Caballero', tipo: 'Eau de Parfum',
  imagen: 'https://res.cloudinary.com/x/hawas.jpg',
  descripcion: 'Fresco, frutal y acuático, con un dulzor que engancha.\n\n'
    + 'Salida: manzana, bergamota, limón, canela\nCorazón: ciruela, flor de azahar, cardamomo\n'
    + 'Fondo: ámbar gris, almizcle, madera flotante, pachulí\n\n'
    + 'Duración: Alta (más de 8 h) · Estela: fuerte\nIdeal para: Día y noche · Clima cálido',
};

describe('concentración, duración y estela del decant', () => {
  test('concentración como en el formulario de completas', () => {
    expect(concentracionDe('Eau de Parfum')).toBe('EDP');
    expect(concentracionDe('Eau de Toilette')).toBe('EDT');
    expect(concentracionDe('Extrait de Parfum')).toBe('Parfum');
    expect(concentracionDe('Parfum Intense')).toBe('Parfum');
    expect(concentracionDe('Elixir')).toBe('Elixir');
    expect(concentracionDe('Eau de Cologne')).toBe('EDC');
    expect(concentracionDe('')).toBe('');
  });
  test('duración por horas (y por palabra si no trae horas)', () => {
    expect(longevidadDe('Alta (más de 8 h)')).toBe('muy-duradera');
    expect(longevidadDe('Alta (mas de 8 h)')).toBe('muy-duradera');
    expect(longevidadDe('Moderada (4-6 h)')).toBe('moderada');
    expect(longevidadDe('Moderada (de 4 a 5hrs)')).toBe('moderada');
    expect(longevidadDe('Baja (2-4 h)')).toBe('baja');
    expect(longevidadDe('Buena duración (6-8 h)')).toBe('duradera');
    expect(longevidadDe('más de 12 h')).toBe('eterna');
    expect(longevidadDe('Alta')).toBe('muy-duradera');
    expect(longevidadDe('')).toBe('');
  });
  test('estela', () => {
    expect(proyeccionDe('fuerte')).toBe('pesada');
    expect(proyeccionDe('moderada')).toBe('moderada');
    expect(proyeccionDe('moderada a pesada')).toBe('pesada');
    expect(proyeccionDe('discreta')).toBe('intima');
    expect(proyeccionDe('')).toBe('');
  });
});

describe('datosDesdeDecant', () => {
  test('llena la ficha completa con lo del decant', () => {
    expect(datosDesdeDecant(hawas)).toEqual({
      decantId: 'h1', nombre: 'Hawas for him', marca: 'Rasasi',
      imagen: 'https://res.cloudinary.com/x/hawas.jpg',
      genero: 'Caballero', concentracion: 'EDP',
      notasSalida: 'Manzana, Bergamota, Limón, Canela',
      notasCorazon: 'Ciruela, Flor de azahar, Cardamomo',
      notasFondo: 'Ámbar gris, Almizcle, Madera flotante, Pachulí',
      ocasion: 'Día y noche · Clima cálido',
      longevidad: 'muy-duradera', proyeccion: 'pesada',
      descripcion: 'Fresco, frutal y acuático, con un dulzor que engancha.',
    });
  });
  test('sin pirámide: las notas van en la descripción; un párrafo libre se queda igual', () => {
    const d = datosDesdeDecant({ id: 'x', nombre: 'X', descripcion: 'Dulce.\n\nNotas: vainilla, ámbar' });
    expect(d.descripcion).toBe('Dulce.\n\nNotas: Vainilla, Ámbar');
    expect(d.notasSalida).toBe('');
    expect(datosDesdeDecant({ descripcion: 'Un aroma limpio y fresco.' }).descripcion).toBe('Un aroma limpio y fresco.');
  });
  test('lo que no trae queda vacío', () => {
    const d = datosDesdeDecant({ id: 'y', nombre: 'Y', genero: 'Niños' });
    expect(d.genero).toBe('');
    expect(d.longevidad).toBe('');
    expect(d.concentracion).toBe('');
  });
});

describe('decantQueCoincide', () => {
  const decants = [
    { id: 'a', nombre: 'Hawas for him', marca: 'Rasasi' },
    { id: 'b', nombre: 'Odyssey Mandarin Sky', marca: 'Armaf' },
    { id: 'c', nombre: 'Odyssey Mandarin Sky Elixir', marca: 'Armaf' },
  ];
  test('mismo nombre y marca, sin importar mayúsculas', () => {
    expect(decantQueCoincide({ nombre: 'Hawas For HIM', marca: 'Rasasi' }, decants).id).toBe('a');
    expect(decantQueCoincide({ nombre: 'Odyssey Mandarin Sky', marca: 'Armaf' }, decants).id).toBe('b');
  });
  test('otra marca, parecido o sin nombre: nada', () => {
    expect(decantQueCoincide({ nombre: 'Hawas for him', marca: 'Lattafa' }, decants)).toBeNull();
    expect(decantQueCoincide({ nombre: 'Odyssey', marca: 'Armaf' }, decants)).toBeNull();
    expect(decantQueCoincide({ nombre: '' }, decants)).toBeNull();
  });
});

describe('lo que enseña la página del decant', () => {
  test('tallas con precio, de menor a mayor (acepta precios en texto)', () => {
    expect(tallasDe({ px100: '700', px50: 450, px30: 0, otro: 5 })).toEqual([{ ml: 50, precio: 450 }, { ml: 100, precio: 700 }]);
    expect(tallasDe(undefined)).toEqual([]);
  });
  test('visible: activa y no agotada', () => {
    expect(completoVisible({ disponibilidad: 'en-stock' })).toBe(true);
    expect(completoVisible({ disponibilidad: 'bajo-pedido' })).toBe(true);
    expect(completoVisible({ disponibilidad: 'agotado' })).toBe(false);
    expect(completoVisible({ activo: false })).toBe(false);
    expect(completoVisible(null)).toBe(false);
  });
  test('resumen de la tarjeta', () => {
    expect(resumenCompleto({ precios: { px100: 700 }, disponibilidad: 'en-stock' }))
      .toEqual({ titulo: 'Botella de 100 ml', precio: '$700', entrega: 'Entrega inmediata' });
    expect(resumenCompleto({ precios: { px50: 1200, px100: 1900 }, disponibilidad: 'bajo-pedido' }))
      .toEqual({ titulo: 'Botellas de 50 y 100 ml', precio: 'Desde $1,200', entrega: 'Bajo pedido' });
    expect(resumenCompleto({}).titulo).toBe('Botella completa');
  });
  test('mensaje de WhatsApp', () => {
    expect(mensajeBuscaCompleto({ nombre: 'Hawas Ice', marca: 'Rasasi' }, 'https://fitoscents.com/producto.html?p=x'))
      .toBe('Hola! Vi el *Hawas Ice* de Rasasi en decant. ¿Lo tienes en botella completa? ¿Qué precio tiene? 🌸\nhttps://fitoscents.com/producto.html?p=x');
  });
});
