// Lee un .xlsx sin librerías: un .xlsx es un zip con XML adentro.
// Devuelve cada hoja como filas de celdas (texto o número). De las fórmulas toma el
// último resultado que guardó Excel (o Google Sheets / LibreOffice), no la fórmula.

const td = new TextDecoder('utf-8');

/** Descomprime "deflate" crudo (lo que usa el zip) con lo que trae el navegador. */
async function inflarNavegador(bytes) {
  const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/** Índice del zip: nombre → {metodo, tam, local}. */
export function entradasZip(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let fin = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('El archivo no es un Excel (.xlsx) válido.');
  const total = dv.getUint16(fin + 10, true);
  let p = dv.getUint32(fin + 16, true);
  const mapa = new Map();
  for (let k = 0; k < total && p + 46 <= u8.length; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const nLen = dv.getUint16(p + 28, true), xLen = dv.getUint16(p + 30, true), cLen = dv.getUint16(p + 32, true);
    mapa.set(td.decode(u8.subarray(p + 46, p + 46 + nLen)), {
      metodo: dv.getUint16(p + 10, true), tam: dv.getUint32(p + 20, true), local: dv.getUint32(p + 42, true),
    });
    p += 46 + nLen + xLen + cLen;
  }
  return { u8, dv, mapa };
}

async function leerEntrada(zip, nombre, inflar) {
  const e = zip.mapa.get(nombre);
  if (!e) return null;
  const { dv, u8 } = zip;
  const ini = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
  const datos = u8.subarray(ini, ini + e.tam);
  if (e.metodo === 0) return td.decode(datos);
  if (e.metodo === 8) return td.decode(await inflar(datos));
  throw new Error('El Excel viene comprimido de una forma que no puedo leer. Guárdalo de nuevo como .xlsx.');
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const sinEntidades = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()];
  return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
});

/** Texto de un <si> o <is>: junta todos sus <t> (el texto con formato viene en pedazos). */
const textoDe = xml => [...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => sinEntidades(m[1])).join('');

const atributo = (etiqueta, nombre) => {
  const m = new RegExp('\\s' + nombre + '="([^"]*)"').exec(etiqueta);
  return m ? sinEntidades(m[1]) : null;
};

/** "A" → 0, "Z" → 25, "AA" → 26. */
export const indiceColumna = letras => [...letras].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Filas de una hoja (XML de xl/worksheets/sheetN.xml). Las celdas vacías quedan ''. */
export function filasDeHoja(xml, compartidos = []) {
  const filas = [];
  for (const m of String(xml).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = /\sr="(\d+)"/.exec(m[1]);
    const iFila = r ? +r[1] - 1 : filas.length;
    const fila = [];
    let col = 0;
    for (const c of (m[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\sr="([A-Z]+)\d+"/.exec(c[1]);
      if (ref) col = indiceColumna(ref[1]);
      const tipo = (/\st="(\w+)"/.exec(c[1]) || [])[1] || 'n';
      const cuerpo = c[2] || '';
      let valor = '';
      if (tipo === 'inlineStr') valor = textoDe(cuerpo);
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo);
        if (v) {
          const s = sinEntidades(v[1]);
          if (tipo === 's') valor = compartidos[+s] ?? '';
          else if (tipo === 'n') valor = s === '' ? '' : Number(s);
          else if (tipo !== 'e') valor = s;          // str (resultado de fórmula), b
        }
      }
      fila[col] = valor;
      col++;
    }
    for (let i = 0; i < fila.length; i++) if (fila[i] === undefined) fila[i] = '';
    filas[iFila] = fila;
  }
  for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = [];
  return filas;
}

/** Todas las hojas del libro, en su orden: [{nombre, filas}]. */
export async function leerXlsx(buf, { inflar = inflarNavegador } = {}) {
  const zip = entradasZip(buf);
  const libro = await leerEntrada(zip, 'xl/workbook.xml', inflar);
  if (!libro) throw new Error('No encontré las hojas del Excel.');
  const rels = (await leerEntrada(zip, 'xl/_rels/workbook.xml.rels', inflar)) || '';
  const destinos = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [atributo(m[0], 'Id'), atributo(m[0], 'Target')]));
  const comp = await leerEntrada(zip, 'xl/sharedStrings.xml', inflar);
  const compartidos = comp ? [...comp.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => textoDe(m[1] || '')) : [];
  const hojas = [];
  for (const m of libro.matchAll(/<sheet\b[^>]*>/g)) {
    const destino = destinos.get(atributo(m[0], 'r:id')) || '';
    const ruta = destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino.replace(/^\.\//, '');
    const xml = await leerEntrada(zip, ruta, inflar);
    if (xml) hojas.push({ nombre: atributo(m[0], 'name') || '', filas: filasDeHoja(xml, compartidos) });
  }
  return hojas;
}
