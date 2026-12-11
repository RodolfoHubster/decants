import { readFileSync } from 'fs';
import { inflateRawSync } from 'zlib';
import { leerXlsx, indiceColumna, sinEntidades, filasDeHoja } from '../assets/js/lector-xlsx.js';
import {
  claveNombre, numeroDePrecio, leerCsv, leerEncabezado, compararPrecios,
  resumenPorTalla, datosDeCambio, itemsDeshacer, csvDePrecios,
} from '../assets/js/importar-precios.js';

const inflar = async b => new Uint8Array(inflateRawSync(b));
const archivo = readFileSync(new URL('./fixtures/precios-prueba.xlsx', import.meta.url));

const PERFUMES = [
  { id: 'kh', nombre: 'Khamrah', marca: 'Lattafa', precios: { 3: 60, 5: 90, 10: 140 } },
  { id: 'lb', nombre: 'Light Blue Eau de Toilette', marca: 'Dolce & Gabbana', precios: { 5: 130, 10: 200, 30: 0 } },
  { id: 'ya', nombre: 'Yara', marca: 'Lattafa', precios: { 5: 85 } },
  { id: 'vi', nombre: 'Viejo', marca: 'X', archivado: true, precios: { 5: 50 } },
];

describe('leer el Excel', () => {
  test('un .xlsx guardado por Excel: textos, acentos, & y resultados de fórmulas', async () => {
    const hojas = await leerXlsx(archivo, { inflar });
    expect(hojas[0].nombre).toBe('Precios 2027');
    const f = hojas[0].filas;
    expect(f[3].slice(0, 4)).toEqual(['Perfume', 'Marca', '5 ml hoy', '5 ml 2027']);
    expect(f[4].slice(0, 4)).toEqual(['Khamrah (agotado)', 'Lattafa', 90, 95]);   // 95 = resultado de la fórmula
    expect(f[4][7]).toBe(85);
    expect(f[5][1]).toBe('Dolce & Gabbana');
    expect(f[6].slice(0, 2)).toEqual(['Ícono Raro', 'Marca <X>']);
    expect(f[5][4]).toBe('');                                                  // celda vacía entre dos llenas
  });

  test('piezas del lector', () => {
    expect([indiceColumna('A'), indiceColumna('Z'), indiceColumna('AA'), indiceColumna('AD')]).toEqual([0, 25, 26, 29]);
    expect(sinEntidades('D&amp;G &lt;3 &#241; &#x41;')).toBe('D&G <3 ñ A');
    const xml = '<sheetData><row r="2"><c r="B2" t="inlineStr"><is><t>hola</t></is></c><c r="D2"><v>7</v></c></row></sheetData>';
    expect(filasDeHoja(xml)).toEqual([[], ['', 'hola', '', 7]]);
  });

  test('un archivo que no es Excel avisa', async () => {
    await expect(leerXlsx(new Uint8Array([1, 2, 3]), { inflar })).rejects.toThrow('no es un Excel');
  });
});

describe('qué columnas usar', () => {
  test('gana el precio nuevo, nunca hoy / ganancia / ahorro', () => {
    const e = leerEncabezado(['Perfume', 'Marca', '5 ml hoy', '5 ml 2027', '5 ml ganancia 2027', '30 ml 2027 (nuevo)', '30 ml: ahorro vs 3 de 10 ml']);
    expect(e).toEqual({ nombre: 0, marca: 1, tallas: { 5: 3, 30: 5 } });
    // el precio de la competencia y la comparación no son precios tuyos
    expect(leerEncabezado(['Perfume', 'Stone 5 ml (competencia)', '5 ml hoy', '5 ml 2027', '5 ml vs Stone']).tallas).toEqual({ 5: 3 });
  });
  test('la lista exportada del panel (2ml, 3ml…)', () => {
    expect(leerEncabezado(['Nombre', 'Marca', 'Familia', '2ml', '3ml', '5ml', '10ml', '30ml']).tallas).toEqual({ 2: 3, 3: 4, 5: 5, 10: 6, 30: 7 });
  });
  test('sin columna de nombre o sin tamaños no es tabla de precios', () => {
    expect(leerEncabezado(['Marca', '5 ml'])).toBeNull();
    expect(leerEncabezado(['Perfume', 'Marca'])).toBeNull();
  });
});

describe('comparar con el catálogo', () => {
  test('el Excel de prueba: sube, empieza el 30 ml y lo vacío no toca nada', async () => {
    const r = compararPrecios(await leerXlsx(archivo, { inflar }), PERFUMES);
    expect(r.tallas).toEqual(['5', '10', '30']);
    expect(r.cambios).toEqual([
      { id: 'kh', nombre: 'Khamrah', marca: 'Lattafa', items: [
        { talla: '5', antes: 90, despues: 95, nuevo: false },
        { talla: '10', antes: 140, despues: 145, nuevo: false },
        { talla: '30', antes: null, despues: 350, nuevo: true },
      ] },
      { id: 'lb', nombre: 'Light Blue Eau de Toilette', marca: 'Dolce & Gabbana', items: [
        { talla: '5', antes: 130, despues: 135, nuevo: false },
        { talla: '10', antes: 200, despues: 210, nuevo: false },
      ] },
    ]);
    expect(r.sinCoincidir).toEqual([{ nombre: 'Ícono Raro', marca: 'Marca <X>', motivo: 'noEsta' }]);
    expect(resumenPorTalla(r.cambios)).toEqual({ 5: { suben: 2, bajan: 0, nuevos: 0 }, 10: { suben: 2, bajan: 0, nuevos: 0 }, 30: { suben: 0, bajan: 0, nuevos: 1 } });
  });

  test('marca escrita distinto: lo encuentra por nombre; nombre repetido: no adivina', () => {
    const ps = [...PERFUMES, { id: 'y2', nombre: 'Yara', marca: 'Otra', precios: {} }];
    const r = compararPrecios([{ filas: [['Nombre', 'Marca', '5ml'], ['KHAMRAH', 'lattafa perfumes', '100'], ['Yara', '', '90']] }], ps);
    expect(r.cambios.map(c => c.id)).toEqual(['kh']);
    expect(r.sinCoincidir).toEqual([{ nombre: 'Yara', marca: '', motivo: 'repetido' }]);
  });

  test('archivados y filas sin precio no cuentan; si un perfume viene dos veces manda la primera', () => {
    const r = compararPrecios([{ filas: [['Perfume', '5 ml'], ['Viejo', 60], ['Yara', ''], ['Yara', 90], ['Yara', 95]] }], PERFUMES);
    expect(r.sinCoincidir.map(x => x.nombre)).toEqual(['Viejo']);
    expect(r.cambios).toEqual([{ id: 'ya', nombre: 'Yara', marca: 'Lattafa', items: [{ talla: '5', antes: 85, despues: 90, nuevo: false }] }]);
  });

  test('sin tabla de precios: error claro', () => {
    expect(compararPrecios([{ filas: [['hola'], ['mundo']] }], PERFUMES).error).toMatch(/No encontré la tabla/);
  });
});

describe('CSV', () => {
  test('la lista exportada se vuelve a importar sin cambios', () => {
    const r = compararPrecios([{ filas: leerCsv(csvDePrecios(PERFUMES)) }], PERFUMES);
    expect(r.cambios).toEqual([]);
    expect(r.iguales).toBe(3);
    expect(csvDePrecios(PERFUMES).split('\n')[0]).toBe('Nombre,Marca,Familia,Categoria,Genero,2ml,3ml,5ml,10ml,30ml');
  });
  test('comillas, comas adentro y punto y coma', () => {
    expect(leerCsv('﻿Nombre,Marca\n"Le ""Beau"", parfum",JPG\r\n')).toEqual([['Nombre', 'Marca'], ['Le "Beau", parfum', 'JPG']]);
    expect(leerCsv('Nombre;5ml\nYara;$1,060')).toEqual([['Nombre', '5ml'], ['Yara', '$1,060']]);
  });
});

describe('guardar y deshacer', () => {
  test('por campo, con la lista de tamaños al día', () => {
    const items = [{ talla: '30', antes: null, despues: 350, nuevo: true }, { talla: '5', antes: 90, despues: 95 }];
    expect(datosDeCambio(PERFUMES[0], items)).toEqual({ 'precios.30': 350, 'precios.5': 95, tamanos: ['3', '5', '10', '30'] });
  });
  test('deshacer regresa lo de antes; un tamaño nuevo vuelve a 0', () => {
    expect(itemsDeshacer([{ talla: '30', antes: null, despues: 350 }, { talla: '5', antes: 90, despues: 95 }]))
      .toEqual([{ talla: '30', antes: 350, despues: 0 }, { talla: '5', antes: 95, despues: 90 }]);
    expect(datosDeCambio(PERFUMES[0], [{ talla: '30', despues: 0 }]).tamanos).toEqual(['3', '5', '10']);
  });
  test('precios escritos de cualquier forma', () => {
    expect(['$1,060', ' 95 ', 95.4, '', 'Agotado', 0, -5, '12.6'].map(numeroDePrecio)).toEqual([1060, 95, 95, null, null, null, null, 13]);
    expect(claveNombre('  Khamrah  (agotado)')).toBe('khamrah');
  });
});
