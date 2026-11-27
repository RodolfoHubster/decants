import { matchSearch, puntajeBusqueda, buscarProductos, populares } from '../assets/js/search-engine.js';

describe('matchSearch', () => {
  test('lo de siempre: parte del nombre, sin acentos ni mayúsculas', () => {
    expect(matchSearch('odyssey', 'Odyssey Mandarin Sky Armaf')).toBe(true);
    expect(matchSearch('lancome', 'La Vie Est Belle Lancôme')).toBe(true);
    expect(matchSearch('mandarin odyssey', 'Odyssey Mandarin Sky')).toBe(true);
  });
  test('acrónimos', () => {
    expect(matchSearch('jpg', 'Le Beau Le Parfum Jean Paul Gaultier')).toBe(true);
    expect(matchSearch('cdn', 'Club de Nuit Intense Man Armaf')).toBe(true);
  });
  test('error de dedo, si empieza con la misma letra', () => {
    expect(matchSearch('savage', 'Sauvage Eau de Parfum Christian Dior')).toBe(true);
    expect(matchSearch('odisey', 'Odyssey Aqua Armaf')).toBe(true);
  });
  test('"beau" ya no encuentra "eau" (antes salían todos los Eau de Toilette)', () => {
    expect(matchSearch('le beau', 'Scandal Eau de Toilette Jean Paul Gaultier')).toBe(false);
    expect(matchSearch('le beau', 'Le Beau Le Parfum Jean Paul Gaultier')).toBe(true);
  });
  test('1 o 2 letras solo al principio de una palabra', () => {
    expect(matchSearch('le', 'Bleu de Chanel Eau de Parfum')).toBe(false);
    expect(matchSearch('le', 'Le Male Elixir')).toBe(true);
    expect(matchSearch('y', 'Y Le Parfum')).toBe(true);
  });
  test('sin espacios: "lebeau" es "Le Beau"', () => {
    expect(matchSearch('lebeau', 'Le Beau Paradise Garden')).toBe(true);
    expect(matchSearch('clubdenuit', 'Club de Nuit Untold')).toBe(true);
  });
  test('vacío encuentra todo; sin texto, nada', () => {
    expect(matchSearch('', 'x')).toBe(true);
    expect(matchSearch('x', '')).toBe(false);
  });
});

describe('puntajeBusqueda', () => {
  const campos = p => [p.nombre, `${p.marca} ${p.nombre}`, p.dupe || ''];
  const pts = (q, p) => puntajeBusqueda(q, campos(p));
  const leBeau = { nombre: 'Le Beau Le Parfum', marca: 'Jean Paul Gaultier' };
  const paradise = { nombre: 'Le Beau Paradise Garden', marca: 'Jean Paul Gaultier' };
  const dupe = { nombre: 'Jaguar for Him', marca: 'Jaguar', dupe: 'Le Beau Le Parfum' };

  test('nombre > marca > original del dupe; y dentro, igual > empieza igual > contiene', () => {
    expect(pts('le beau le parfum', leBeau)).toBeGreaterThan(pts('le beau le parfum', paradise));
    expect(pts('le beau', leBeau)).toBeGreaterThan(pts('le beau', dupe));
    expect(pts('parfum', leBeau)).toBeGreaterThan(pts('gaultier', leBeau));
    expect(pts('gaultier', leBeau)).toBeGreaterThan(pts('le beau', dupe));
    expect(pts('le beau', dupe)).toBeGreaterThan(0);
  });
  test('los espacios no importan', () => {
    expect(pts('lebeau', leBeau)).toBe(pts('le beau', leBeau));
  });
  test('lo que no coincide vale 0', () => {
    expect(pts('khamrah', leBeau)).toBe(0);
    expect(puntajeBusqueda('', ['x'])).toBe(0);
  });
});

describe('buscador de la lupa', () => {
  const items = [
    { id: 'a', nombre: 'Hawas for him', marca: 'Rasasi', clicks: 40 },
    { id: 'b', nombre: 'Hawas Ice', marca: 'Rasasi', clicks: 90 },
    { id: 'c', nombre: 'Scandal', marca: 'Jean Paul Gaultier', clicks: 70 },
    { id: 'd', nombre: 'Hawas Elixir', marca: 'Rasasi', clicks: 10, agotado: true },
    { id: 'e', nombre: 'Odyssey', marca: 'Armaf', clicks: 5 },
  ];
  const agotado = p => !!p.agotado;
  test('primero lo que más coincide; lo agotado al final', () => {
    const r = buscarProductos(items, 'hawas ice', { agotado });
    expect(r.lista.map(p => p.id)).toEqual(['b']);
    expect(buscarProductos(items, 'hawas', { agotado }).lista.map(p => p.id)).toEqual(['a', 'b', 'd']);
  });
  test('por marca y con límite; total dice cuántos hay', () => {
    const r = buscarProductos(items, 'rasasi', { limite: 2, agotado });
    expect(r.lista).toHaveLength(2);
    expect(r.total).toBe(3);
  });
  test('vacío o sin coincidencias', () => {
    expect(buscarProductos(items, '  ')).toEqual({ lista: [], total: 0 });
    expect(buscarProductos(items, 'zzzz')).toEqual({ lista: [], total: 0 });
  });
  test('populares: lo más visto, sin agotados', () => {
    expect(populares(items, 3, agotado).map(p => p.id)).toEqual(['b', 'c', 'a']);
  });
});
