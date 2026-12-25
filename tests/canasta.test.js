import {
  agregar, itemDe, cambiarTamano, cambiarPerfume, cambiarPrecio, cambiarCantidad, moverACliente, juntarClientes,
  quitar, quitarCliente, ponerEspecial, fundir, esPro, nombreLimpio, etiquetaMl, indiceCatalogo, opcionesDe, precioDe,
  tamanoParecido, totalDe, dejarEn, precioNormal, descuentoDe, aplicarDescuento, ajustarDescuento, conDescuento, dejarRenglonEn, restoRepetido, tallaTexto, billetes, redondeos, sugeridos,
  guardarCatalogo, leerCatalogo,
} from '../assets/js/canasta.js';
import { claveCanasta } from '../assets/js/pos-cliente.js';

const AHORA = 1_800_000_000_000;
const HAWAS = { id: 'h', tipo: 'perfume', nombre: 'Hawas Ice', marca: 'Rasasi', imagen: 'h.jpg', precios: { 3: 75, 5: 95, 10: 170 }, genero: 'Caballero', familia: 'Marino', estado: 'normal', lote: 'lh', clicks: 9 };
const KHAMRAH = { id: 'k', tipo: 'perfume', nombre: 'Khamrah', marca: 'Lattafa', imagen: 'k.jpg', precios: { 3: 70, 5: 95, 10: 150 }, genero: 'Unisex', familia: 'Especiado', estado: 'normal', lote: 'lk', clicks: 20 };
const LIBRE = { id: 'l', tipo: 'perfume', nombre: 'Libre', marca: 'YSL', imagen: 'l.jpg', precios: { 2: 100, 3: 140 }, genero: 'Dama', familia: 'Floral', estado: 'normal', lote: 'll', clicks: 5 };
const COMBO = { id: 'c', tipo: 'paquete', nombre: 'Combo', marca: 'Combos Fitoscents', precios: { 3: 169, 5: 239 }, elegir: 2, items: [{ id: 'h', nombre: 'Hawas Ice' }, { id: 'k', nombre: 'Khamrah' }] };

const linea = (prod, ml, cid = 1, cant = 1, x = {}) => ({ ...itemDe(prod, ml, { cid }), cant, addedAt: AHORA - 1000 * cid - Number(ml), ...x });
const suma = (cart, cid) => totalDe(cart, cid).total;

describe('agregar', () => {
  test('lo mismo se suma; otro tamaño, otro cliente o PRO va aparte', () => {
    let c = agregar([], itemDe(HAWAS, '5'), AHORA);
    c = agregar(c, itemDe(HAWAS, '5'), AHORA + 5);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ cant: 2, precio: 95, addedAt: AHORA + 5, loteId: 'lh', reforzada: false });
    c = agregar(c, itemDe(HAWAS, '3'), AHORA);
    c = agregar(c, itemDe(HAWAS, '5', { cid: 2 }), AHORA);
    c = agregar(c, itemDe(HAWAS, '5', { pro: true }), AHORA);
    expect(c.map(i => i.precio)).toEqual([95, 75, 95, 110]);
  });

  test('cada renglón queda con una hora distinta (es parte de su clave)', () => {
    let c = agregar([], itemDe(HAWAS, '5'), AHORA);
    c = agregar(c, itemDe(HAWAS, '5', { pro: true }), AHORA);
    expect(new Set(c.map(claveCanasta)).size).toBe(2);
  });

  test('no cambia la canasta que recibe (así se puede deshacer)', () => {
    const antes = [linea(HAWAS, '5')];
    const copia = JSON.stringify(antes);
    agregar(antes, itemDe(HAWAS, '5'), AHORA);
    cambiarTamano(antes, 0, { ml: '10' }, HAWAS);
    dejarEn(antes, 1, 50);
    expect(JSON.stringify(antes)).toBe(copia);
  });
});

describe('"mejor de otro tamaño"', () => {
  test('cambia tamaño y precio, y conserva cliente, cantidad y botella', () => {
    const [r] = cambiarTamano([linea(HAWAS, '3', 2, 2)], 0, { ml: '5' }, HAWAS);
    expect(r).toMatchObject({ ml: '5', precio: 95, cant: 2, cartClientId: 2, loteId: 'lh' });
  });

  test('de los 3, uno que sea de 10: se separa solo esa pieza', () => {
    const c = cambiarTamano([linea(HAWAS, '5', 1, 3)], 0, { ml: '10' }, HAWAS, { cuantas: 1, ahora: AHORA });
    expect(c.map(i => [i.ml, i.cant, i.precio])).toEqual([['5', 2, 95], ['10', 1, 170]]);
    expect(new Set(c.map(claveCanasta)).size).toBe(2);
  });

  test('si ya llevaba uno de ese tamaño, se juntan', () => {
    const c = cambiarTamano([linea(HAWAS, '3'), linea(HAWAS, '5')], 0, { ml: '5' }, HAWAS);
    expect(c).toHaveLength(1);
    expect(c[0].cant).toBe(2);
  });

  test('PRO suma el extra; al pasar a 3 ml se quita', () => {
    const pro = cambiarTamano([linea(HAWAS, '5')], 0, { ml: '5', pro: true }, HAWAS, { extra: 20 });
    expect(pro[0]).toMatchObject({ precio: 115, reforzada: true });
    const [tres] = cambiarTamano(pro, 0, { ml: '3', pro: true }, HAWAS, { extra: 20 });
    expect(tres).toMatchObject({ precio: 75, reforzada: false });
  });

  test('un precio rebajado no se arrastra al tamaño nuevo', () => {
    const rebajado = cambiarPrecio([linea(HAWAS, '3')], 0, 60);
    const [r] = cambiarTamano(rebajado, 0, { ml: '10' }, HAWAS);
    expect(r.precio).toBe(170);
    expect(r).not.toHaveProperty('precioLista');
  });

  test('un tamaño que no se vende no cambia nada', () => {
    expect(cambiarTamano([linea(HAWAS, '5')], 0, { ml: '30' }, HAWAS)[0].ml).toBe('5');
  });

  test('los renglones viejos "(Travel)" se siguen reconociendo', () => {
    const viejo = { id: 'h', nombre: 'Hawas Ice (Travel)', ml: '5', precio: 110, cant: 1 };
    expect(esPro(viejo)).toBe(true);
    expect(nombreLimpio(viejo)).toBe('Hawas Ice');
    const [r] = cambiarTamano([viejo], 0, { ml: '5', pro: false }, HAWAS);
    expect(r).toMatchObject({ nombre: 'Hawas Ice', precio: 95, reforzada: false });
  });
});

describe('"mejor otro perfume"', () => {
  test('mismo tamaño, cliente y cantidad; la botella es la del nuevo', () => {
    const [r] = cambiarPerfume([linea(HAWAS, '10', 3, 2)], 0, KHAMRAH);
    expect(r).toMatchObject({ id: 'k', nombre: 'Khamrah', ml: '10', precio: 150, cant: 2, cartClientId: 3, loteId: 'lk' });
  });

  test('conserva el envase PRO', () => {
    const pro = cambiarTamano([linea(HAWAS, '5')], 0, { ml: '5', pro: true }, HAWAS);
    expect(cambiarPerfume(pro, 0, KHAMRAH)[0]).toMatchObject({ precio: 110, reforzada: true });
  });

  test('si el nuevo no tiene ese tamaño, toma el más parecido', () => {
    expect(tamanoParecido(LIBRE, '5')).toEqual({ ml: '3', precio: 140, exacto: false });
    expect(cambiarPerfume([linea(HAWAS, '5')], 0, LIBRE)[0]).toMatchObject({ ml: '3', precio: 140 });
  });

  test('de paquete a perfume no se lleva los perfumes del paquete', () => {
    const paq = { ...itemDe(COMBO, '5', { elegidos: COMBO.items }), addedAt: AHORA };
    expect(paq.nombre).toBe('Combo [Hawas Ice, Khamrah]');
    const [r] = cambiarPerfume([paq], 0, HAWAS);
    expect(r).not.toHaveProperty('paqueteItems');
    expect(r.nombre).toBe('Hawas Ice');
  });

  test('de botella sellada a otro perfume se quita el costo de la botella', () => {
    const sellada = ponerEspecial([linea(HAWAS, '5')], 0, { ml: 'Completo', precio: 950, costo: 600 });
    expect(sellada[0]).toMatchObject({ ml: 'Completo', precio: 950, costoCompleto: 600 });
    expect(sellada[0]).not.toHaveProperty('loteId');
    const [r] = cambiarPerfume(sellada, 0, KHAMRAH);
    expect(r).toMatchObject({ ml: '5', loteId: 'lk' });
    expect(r).not.toHaveProperty('costoCompleto');
  });

  test('sellada o resto de otro perfume: sigue siendo sellada o resto, con su precio y su costo', () => {
    const sellada = ponerEspecial([linea(HAWAS, '5')], 0, { ml: 'Completo', precio: 950, costo: 600 });
    const [r] = cambiarPerfume(sellada, 0, KHAMRAH, { especial: { precio: 890, costo: '500' } });
    expect(r).toMatchObject({ id: KHAMRAH.id, nombre: 'Khamrah', ml: 'Completo', precio: 890, costoCompleto: 500 });
    expect(r).not.toHaveProperty('loteId');
    const resto = ponerEspecial([linea(HAWAS, '5')], 0, { ml: 'Resto', precio: 200 });
    expect(cambiarPerfume(resto, 0, KHAMRAH, { especial: { precio: 180 } })[0]).toMatchObject({ ml: 'Resto', precio: 180, loteId: 'lk' });
    // De dos selladas, solo una cambia.
    const dos = cambiarPerfume([{ ...sellada[0], cant: 2 }], 0, KHAMRAH, { cuantas: 1, especial: { precio: 890, costo: 500 } });
    expect(dos.map(i => [i.nombre, i.cant, i.precio, i.costoCompleto])).toEqual([['Hawas Ice', 1, 950, 600], ['Khamrah', 1, 890, 500]]);
  });

  test('la talla de una venta se lee en español', () => {
    expect(['5', 'Resto', 'Completo', 'Paquete 5', undefined].map(tallaTexto))
      .toEqual(['5 ml', 'Resto de botella', 'Botella sellada', 'Paquete 5', '—']);
  });

  test('resto solo hay uno por botella', () => {
    const c = ponerEspecial([linea(HAWAS, '5', 1, 3)], 0, { ml: 'Resto', precio: 200 });
    expect(c.map(i => [i.ml, i.cant])).toEqual([['5', 2], ['Resto', 1]]);
    expect(restoRepetido(c, { id: HAWAS.id, ml: 'Resto', loteId: c[1].loteId })).toBe(true);
    expect(restoRepetido(c, { id: HAWAS.id, ml: 'Resto', loteId: 'otra-botella' })).toBe(false);
    expect(restoRepetido(c, { id: HAWAS.id, ml: '5' })).toBe(false);
  });

  test('"dame 400 y se arma": el renglón queda en ese total exacto y se acuerda del normal', () => {
    const c = dejarRenglonEn([linea(HAWAS, '5', 1, 3), linea(KHAMRAH, '3')], 0, 250, AHORA);
    expect(c.filter(i => i.id === HAWAS.id).reduce((t, i) => t + i.precio * i.cant, 0)).toBe(250);
    expect(c.filter(i => i.id === HAWAS.id).every(i => i.precioLista === 95)).toBe(true);
    expect(c.find(i => i.id === KHAMRAH.id)).not.toHaveProperty('precioLista');
  });
});

describe('clientes', () => {
  test('mover una pieza a otro cliente', () => {
    const c = moverACliente([linea(HAWAS, '5', 1, 2)], 0, 2, { cuantas: 1, ahora: AHORA });
    expect(c.map(i => [i.cartClientId, i.cant])).toEqual([[1, 1], [2, 1]]);
  });
  test('juntar dos que eran la misma persona', () => {
    const c = juntarClientes([linea(HAWAS, '5', 1), linea(HAWAS, '5', 2), linea(KHAMRAH, '3', 2)], 2, 1);
    expect(c.map(i => [i.id, i.cartClientId, i.cant])).toEqual([['h', 1, 2], ['k', 1, 1]]);
  });
  test('quitar un renglón, un cliente, y bajar a 0', () => {
    const c = [linea(HAWAS, '5', 1), linea(KHAMRAH, '3', 2)];
    expect(quitar(c, 0)).toHaveLength(1);
    expect(quitarCliente(c, 2).map(i => i.id)).toEqual(['h']);
    expect(cambiarCantidad(c, 1, 0).map(i => i.id)).toEqual(['h']);
    expect(cambiarCantidad(c, 1, 4)[1].cant).toBe(4);
  });
});

describe('cobrar', () => {
  test('dejar en un total: la suma da exacta con cualquier combinación', () => {
    const cart = [linea(HAWAS, '5', 1, 3), linea(KHAMRAH, '10', 1, 2), linea(LIBRE, '3', 1, 1), linea(HAWAS, '3', 2, 1)];
    const normal = totalDe(cart, 1).normal;
    for (let t = 0; t <= normal + 40; t++) {
      const c = dejarEn(cart, 1, t, AHORA);
      expect(suma(c, 1)).toBe(t);
      expect(totalDe(c, 1).normal).toBe(normal);
      expect(totalDe(c, 1).piezas).toBe(6);
      expect(c.every(i => Number.isInteger(i.precio) && i.precio >= 0)).toBe(true);
      expect(new Set(c.map(claveCanasta)).size).toBe(c.length);
      expect(suma(c, 2)).toBe(75);
    }
  });

  test('volver al precio normal deja todo como estaba', () => {
    const cart = [linea(HAWAS, '5', 1, 3), linea(KHAMRAH, '10', 1, 2)];
    const c = precioNormal(dejarEn(cart, 1, 501, AHORA), 1);
    expect(c.map(i => [i.id, i.cant, i.precio])).toEqual([['h', 3, 95], ['k', 2, 150]]);
    expect(c.every(i => i.precioLista === undefined)).toBe(true);
  });

  test('precio a mano: se acuerda del normal y 0 es cortesía', () => {
    const c = cambiarPrecio([linea(HAWAS, '5', 1, 2)], 0, 80, { cuantas: 1, ahora: AHORA });
    expect(c.map(i => [i.precio, i.precioLista])).toEqual([[95, undefined], [80, 95]]);
    expect(cambiarPrecio(c, 1, 95)).toHaveLength(1);
    expect(cambiarPrecio(c, 0, 0)[0].precio).toBe(0);
  });

  test('el descuento por cantidad de la tienda: solo decants, y se nota si ya está puesto', () => {
    const paq = { ...itemDe(COMBO, '5', { elegidos: COMBO.items }), addedAt: 1 };
    const cart = [linea(HAWAS, '5', 1, 2), linea(KHAMRAH, '3', 1, 1), paq];
    expect(descuentoDe(cart, 1, null)).toMatchObject({ pct: 5, base: 260, monto: 13, falta: 13 });
    const c = aplicarDescuento(cart, 1, null, AHORA);
    expect(suma(c, 1)).toBe(260 - 13 + 239);
    expect(c.find(i => i.id === 'c').precio).toBe(239);
    expect(descuentoDe(c, 1, null).falta).toBe(0);
    // Dos veces no descuenta dos veces.
    expect(suma(aplicarDescuento(c, 1, null, AHORA), 1)).toBe(suma(c, 1));
  });

  test('si después se lleva más, ofrece lo que falta', () => {
    let c = aplicarDescuento([linea(HAWAS, '5', 1, 3)], 1, null, AHORA);
    c = agregar(c, { ...itemDe(KHAMRAH, '10'), cant: 2 }, AHORA + 9);
    expect(descuentoDe(c, 1, null)).toMatchObject({ pct: 7, falta: 41 - 14 });
    expect(suma(aplicarDescuento(c, 1, null, AHORA), 1)).toBe(585 - 41);
  });

  test('el descuento puesto se ajusta solo: si quita piezas vuelve a normal, si llega al siguiente nivel sube', () => {
    const c = aplicarDescuento([linea(HAWAS, '5', 1, 3)], 1, null, AHORA);
    expect(conDescuento(c, 1)).toBe(true);
    const poco = ajustarDescuento(cambiarCantidad(c, 0, 1), 1, null, AHORA);
    expect(suma(poco, 1)).toBe(95 * poco.reduce((s, i) => s + i.cant, 0));
    expect(conDescuento(poco, 1)).toBe(false);
    expect(poco.every(i => i.precioLista === undefined)).toBe(true);
    const mas = ajustarDescuento(agregar(c, { ...itemDe(KHAMRAH, '10'), cant: 2 }, AHORA + 9), 1, null, AHORA);
    expect(suma(mas, 1)).toBe(585 - 41);
    // Volver a ajustar no descuenta dos veces.
    expect(suma(ajustarDescuento(mas, 1, null, AHORA), 1)).toBe(585 - 41);
  });

  test('un precio pactado no se mueve al poner el descuento a lo demás', () => {
    const c = cambiarPrecio([linea(KHAMRAH, '10', 1, 1), linea(HAWAS, '5', 1, 3)], 0, 130);
    expect(descuentoDe(c, 1, null)).toMatchObject({ piezas: 4, pct: 5, base: 285, falta: 14 });
    const d = aplicarDescuento(c, 1, null, AHORA);
    expect(d.find(i => i.id === KHAMRAH.id)).toMatchObject({ precio: 130 });
    expect(suma(d, 1)).toBe(130 + 285 - 14);
    // Toda la cuenta pactada: ya no ofrece más descuento.
    expect(descuentoDe(dejarEn(c, 1, 380, AHORA), 1, null).falta).toBe(0);
  });

  test('ajustar no toca los precios puestos a mano ni a quien no tiene descuento', () => {
    const sin = [linea(HAWAS, '5', 1, 4)];
    expect(ajustarDescuento(sin, 1, null, AHORA)).toEqual(sin);
    // A mano en $50: se queda en 50 y los otros 3 siguen con 5 % (4 decants).
    let c = aplicarDescuento([linea(HAWAS, '5', 1, 3), linea(KHAMRAH, '3', 1, 1)], 1, null, AHORA);
    const idx = c.findIndex(i => i.id === KHAMRAH.id);
    c = ajustarDescuento(cambiarPrecio(c, idx, 50), 1, null, AHORA);
    expect(c.find(i => i.id === KHAMRAH.id).precio).toBe(50);
    expect(suma(c, 1)).toBe(50 + 285 - 14);
    // De vuelta al normal a propósito: el descuento no lo vuelve a bajar.
    const lista = KHAMRAH.precios['3'];
    let n = aplicarDescuento([linea(HAWAS, '5', 1, 3), linea(KHAMRAH, '3', 1, 1)], 1, null, AHORA);
    n = ajustarDescuento(cambiarPrecio(n, n.findIndex(i => i.id === KHAMRAH.id), lista), 1, null, AHORA);
    expect(n.find(i => i.id === KHAMRAH.id).precio).toBe(lista);
    // "Déjamelos en…" es un trato: deja de ser descuento por cantidad.
    expect(conDescuento(dejarEn(n, 1, 250, AHORA), 1)).toBe(false);
  });

  test('billetes y totales cerrados', () => {
    expect(billetes(265)).toEqual([300, 400, 500, 1000]);
    expect(billetes(500)).toEqual([600, 1000]);
    expect(billetes(0)).toEqual([]);
    expect(redondeos(265)).toEqual([260, 250]);
    expect(redondeos(95)).toEqual([90, 80]);
    expect(redondeos(440)).toEqual([430, 400]);
    expect(redondeos(0)).toEqual([]);
  });
});

describe('catálogo de la canasta', () => {
  const cat = indiceCatalogo({
    perfumes: [
      { id: 'a', nombre: 'A', precios: { 5: 90, 2: 0, 10: 160 }, estadoStock: 'agotado', loteActivo: 'x' },
      { id: 'b', nombre: 'B', archivado: true, precios: { 5: 90 } },
      { id: 'acc', nombre: 'Funda', isAccesorio: true, precio: 40 },
    ],
    paquetes: [{ id: 'p', nombre: 'P', precios: { 5: 200 }, esPersonalizable: true, maxSeleccion: 4, items: [{ id: 'a', nombre: 'A', imagen: 'z' }] },
      { id: 's', nombre: 'S', esSorpresa: true, precios: { 3: 30 } }, { id: 'q', nombre: 'Q', activo: false }],
    accesorios: [{ id: 'acc', nombre: 'Funda', precio: 40 }],
  });
  test('sin archivados ni inactivos, y sin tamaños vacíos', () => {
    expect(cat.map(p => p.id)).toEqual(['a', 'p', 's', 'acc']);
    expect(opcionesDe(cat[0])).toEqual([{ ml: '5', precio: 90 }, { ml: '10', precio: 160 }]);
    expect(cat[0]).toMatchObject({ estado: 'agotado', lote: 'x' });
    expect(cat[1]).toMatchObject({ elegir: 4, items: [{ id: 'a', nombre: 'A' }] });
    expect(cat[2].elegir).toBe(1);
    expect(opcionesDe(cat[3])).toEqual([{ ml: '1 ud', precio: 40 }]);
  });
  test('precioDe', () => {
    expect(precioDe(HAWAS, '10', true, 15)).toBe(185);
    expect(precioDe(HAWAS, '3', true, 15)).toBe(75);
    expect(precioDe(HAWAS, '30')).toBeNull();
  });
  test('se guarda y se lee del teléfono; roto o vacío no truena', () => {
    const m = new Map();
    const almacen = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    expect(leerCatalogo(almacen)).toBeNull();
    guardarCatalogo({ lista: cat, proExtra: 15, descuento: null }, almacen, 7);
    expect(leerCatalogo(almacen)).toMatchObject({ t: 7, proExtra: 15 });
    m.set('fitoCatalogo', '{roto');
    expect(leerCatalogo(almacen)).toBeNull();
  });
  test('sugeridos: parecidos primero, sin agotados, sin el mismo y con ese tamaño', () => {
    const otro = { ...HAWAS, id: 'h2', nombre: 'Aqua', clicks: 1 };
    const agot = { ...HAWAS, id: 'h3', estado: 'agotado', clicks: 99 };
    const s = sugeridos([HAWAS, KHAMRAH, LIBRE, COMBO, otro, agot], linea(HAWAS, '5'));
    expect(s.parecidos.map(p => p.id)).toEqual(['h2']);
    expect(s.populares.map(p => p.id)).toEqual(['k']);
  });
});

test('fundir y etiquetas', () => {
  expect(fundir([linea(HAWAS, '5'), linea(HAWAS, '5')])[0].cant).toBe(2);
  expect(['5', 'Resto', 'Completo', '1 ud'].map(etiquetaMl)).toEqual(['5 ml', 'Resto de botella', 'Botella sellada', '1 pieza']);
});
