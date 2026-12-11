// Perfumes → "Importar precios": eliges el Excel o CSV, te enseña qué cambia
// y guarda solo lo marcado. Antes de guardar descarga un respaldo con los precios de hoy.

import { db, doc, writeBatch } from './firebase-config.js';
import { leerXlsx } from './lector-xlsx.js';
import { leerCsv, compararPrecios, resumenPorTalla, datosDeCambio, itemsDeshacer, csvDePrecios } from './importar-precios.js';
import { toast } from './toast.js';

let estado = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = n => '$' + Number(n).toLocaleString('es-MX');
const fechaHoy = () => new Date().toLocaleDateString('en-CA');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function avisar(titulo, texto) {
  if (window.Swal) window.Swal.fire({ icon: 'error', title: titulo, text: texto });
  else toast(texto, 'error');
}

/**
 * Abre el selector de archivo.
 * opciones: { perfumes: () => lista en memoria, alGuardar: () => volver a pintar }
 */
export function elegirArchivo(opciones) {
  let input = document.getElementById('imp-archivo');
  if (!input) {
    input = document.createElement('input');
    Object.assign(input, { type: 'file', id: 'imp-archivo', accept: '.xlsx,.csv', hidden: true });
    input.addEventListener('change', () => {
      const archivo = input.files[0];
      const op = input._opciones;
      input.value = '';
      if (archivo) importarArchivo(archivo, op);
    });
    document.body.appendChild(input);
  }
  input._opciones = opciones;
  input.click();
}

/** Lee el archivo y abre la vista previa. */
export async function importarArchivo(archivo, op) {
  let hojas;
  try {
    if (/\.csv$/i.test(archivo.name)) hojas = [{ nombre: archivo.name, filas: leerCsv(await archivo.text()) }];
    else if (/\.xlsx$/i.test(archivo.name)) hojas = await leerXlsx(await archivo.arrayBuffer());
    else throw new Error('Usa un Excel (.xlsx) o un archivo .csv. Si es un .xls viejo, ábrelo en Excel y guárdalo como .xlsx.');
  } catch (e) {
    console.error('Importar precios:', e);
    avisar('No pude leer el archivo', e.message || 'Revisa que sea el Excel de precios.');
    return;
  }
  const r = compararPrecios(hojas, op.perfumes());
  if (r.error) { avisar('Ese archivo no trae precios', r.error); return; }
  estado = { ...r, archivo: archivo.name, op, apagadas: new Set(), quitados: new Set() };
  const m = modal();
  pintar();
  m.classList.add('open');
}

function modal() {
  let m = document.getElementById('modal-importar');
  if (m) return m;
  m = document.createElement('div');
  m.className = 'modal-overlay';
  m.id = 'modal-importar';
  m.innerHTML = `<div class="modal-box imp-caja">
      <div class="modal-header"><h4><i class="bi bi-upload"></i> Importar precios</h4>
        <button class="btn-icon" data-imp="cerrar" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button></div>
      <div class="modal-body" id="imp-cuerpo"></div>
      <div class="modal-footer">
        <button class="btn btn-outline" data-imp="cerrar">Cancelar</button>
        <button class="btn btn-primary" id="imp-guardar" data-imp="guardar"></button>
      </div></div>`;
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-imp]');
    if (e.target === m || (b && b.dataset.imp === 'cerrar')) cerrar();
    else if (b && b.dataset.imp === 'guardar') guardar();
  });
  m.addEventListener('change', e => {
    const t = e.target;
    if (!estado) return;
    if (t.dataset.talla) {
      if (t.checked) estado.apagadas.delete(t.dataset.talla); else estado.apagadas.add(t.dataset.talla);
      document.getElementById('imp-cuerpo').classList.toggle('sin-' + t.dataset.talla, !t.checked);
    } else if (t.dataset.pid) {
      if (t.checked) estado.quitados.delete(t.dataset.pid); else estado.quitados.add(t.dataset.pid);
    }
    contar();
  });
  document.body.appendChild(m);
  return m;
}

function cerrar() {
  const m = document.getElementById('modal-importar');
  if (m) m.classList.remove('open');
}

/** Un cambio grande suele ser error de dedo (1500 en vez de 150). */
const esRaro = it => !it.nuevo && (it.despues > it.antes * 1.6 || it.despues < it.antes * 0.6);

function chipCambio(it) {
  const raro = esRaro(it) ? ' raro" title="Cambio grande: revisa que no sea un error de dedo' : '';
  if (it.nuevo) return `<span class="imp-c nuevo" data-talla="${it.talla}">${it.talla} ml <em>nuevo</em> <b>${pesos(it.despues)}</b></span>`;
  return `<span class="imp-c ${it.despues > it.antes ? 'sube' : 'baja'}${raro}" data-talla="${it.talla}">${esRaro(it) ? '<i class="bi bi-exclamation-triangle"></i> ' : ''}${it.talla} ml <s>${pesos(it.antes)}</s> → <b>${pesos(it.despues)}</b></span>`;
}

function pintar() {
  const { cambios, sinCoincidir, iguales, tallas, archivo } = estado;
  const res = resumenPorTalla(cambios);
  const chips = tallas.map(t => {
    const x = res[t] || { suben: 0, bajan: 0, nuevos: 0 };
    const partes = [x.suben && `${x.suben} suben`, x.bajan && `${x.bajan} bajan`, x.nuevos && `${x.nuevos} nuevos`].filter(Boolean).join(' · ') || 'sin cambios';
    return `<label class="imp-talla"><input type="checkbox" data-talla="${t}" checked><b>${t} ml</b><small>${partes}</small></label>`;
  }).join('');
  const nuevos = Object.values(res).some(x => x.nuevos);
  const raros = cambios.reduce((t, c) => t + c.items.filter(esRaro).length, 0);
  const filas = cambios.map(c => `<label class="imp-fila" data-id="${esc(c.id)}">
      <input type="checkbox" data-pid="${esc(c.id)}" checked>
      <div><b>${esc(c.nombre)}</b> <small>${esc(c.marca)}</small>
        <div class="imp-cambios">${c.items.map(chipCambio).join('')}</div></div></label>`).join('');
  const faltan = sinCoincidir.map(x => `<li><b>${esc(x.nombre)}</b>${x.marca ? ` <small>${esc(x.marca)}</small>` : ''} — ${x.motivo === 'repetido' ? 'tienes dos con ese nombre: cámbialo a mano' : 'no está en tu catálogo (o está archivado)'}</li>`).join('');

  const cuerpo = document.getElementById('imp-cuerpo');
  cuerpo.className = 'modal-body';
  cuerpo.innerHTML = `
    <p class="imp-resumen"><i class="bi bi-file-earmark-spreadsheet"></i> <b>${esc(archivo)}</b>: ${plural(cambios.length, 'perfume cambia', 'perfumes cambian')}${iguales ? ` · ${plural(iguales, 'ya tenía', 'ya tenían')} esos precios` : ''}${sinCoincidir.length ? ` · <span class="imp-ojo">${sinCoincidir.length} no los encontré</span>` : ''}.</p>
    <div class="imp-tallas">${chips}</div>
    ${nuevos ? `<div class="imp-aviso"><i class="bi bi-info-circle"></i><span>Los <b>nuevo</b> son tamaños que hoy no vendes: con precio se empiezan a ofrecer. Si ese tamaño está apagado en Ajustes → Disponibilidad, sigue sin salir en la tienda hasta que lo prendas.</span></div>` : ''}
    ${raros ? `<div class="imp-aviso ojo"><i class="bi bi-exclamation-triangle"></i><span>${plural(raros, 'precio cambia', 'precios cambian')} más de 60%: revisa que no sea un error de dedo (vienen marcados).</span></div>` : ''}
    <p class="imp-ayuda">Una celda vacía en el archivo no cambia nada. Desmarca el tamaño o el perfume que no quieras tocar. Antes de guardar se descarga un respaldo con tus precios de hoy.</p>
    <div class="imp-lista">${filas || '<div class="imp-vacio">Todos los precios del archivo ya son los que tienes.</div>'}</div>
    ${faltan ? `<details class="imp-faltan"><summary>${plural(sinCoincidir.length, 'renglón del archivo no lo encontré', 'renglones del archivo no los encontré')}</summary><ul>${faltan}</ul></details>` : ''}`;
  contar();
}

function seleccion() {
  return estado.cambios
    .filter(c => !estado.quitados.has(c.id))
    .map(c => ({ ...c, items: c.items.filter(it => !estado.apagadas.has(it.talla)) }))
    .filter(c => c.items.length);
}

function contar() {
  const sel = seleccion();
  const n = sel.reduce((t, c) => t + c.items.length, 0);
  const b = document.getElementById('imp-guardar');
  b.disabled = !n;
  b.innerHTML = n ? `<i class="bi bi-check2"></i> Guardar ${plural(n, 'precio', 'precios')} en ${plural(sel.length, 'perfume', 'perfumes')}` : 'Nada que guardar';
  document.querySelectorAll('#imp-cuerpo .imp-fila').forEach(f => {
    const c = estado.cambios.find(x => x.id === f.dataset.id);
    f.classList.toggle('vacia', estado.quitados.has(c.id) || !c.items.some(it => !estado.apagadas.has(it.talla)));
  });
}

function descargar(nombre, texto) {
  const url = URL.createObjectURL(new Blob(['﻿', texto], { type: 'text/csv;charset=utf-8;' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Escribe por campo, de 400 en 400 (Firestore acepta 500 por lote), y actualiza la memoria. */
async function escribir(sel, perfumes) {
  const porId = new Map(perfumes.map(p => [p.id, p]));
  for (let i = 0; i < sel.length; i += 400) {
    const lote = writeBatch(db);
    sel.slice(i, i + 400).forEach(c => lote.update(doc(db, 'perfumes', c.id), datosDeCambio(porId.get(c.id), c.items)));
    await lote.commit();
  }
  sel.forEach(c => {
    const p = porId.get(c.id);
    if (!p) return;
    const datos = datosDeCambio(p, c.items);
    p.precios = { ...(p.precios || {}) };
    c.items.forEach(it => { p.precios[it.talla] = it.despues; });
    p.tamanos = datos.tamanos;
  });
}

async function guardar() {
  const sel = seleccion();
  if (!sel.length) return;
  const n = sel.reduce((t, c) => t + c.items.length, 0);
  const { op } = estado;
  if (window.Swal) {
    const r = await window.Swal.fire({
      icon: 'question', title: `¿Guardar ${plural(n, 'precio', 'precios')}?`,
      html: `En ${plural(sel.length, 'perfume', 'perfumes')}. La tienda los muestra en unos minutos.<br><small>Primero se descarga un respaldo con tus precios de hoy.</small>`,
      showCancelButton: true, confirmButtonText: 'Sí, guardar', cancelButtonText: 'Revisar otra vez',
    });
    if (!r.isConfirmed) return;
  }
  const btn = document.getElementById('imp-guardar');
  btn.disabled = true;
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando…';
  const respaldo = `Respaldo_precios_${fechaHoy()}.csv`;
  descargar(respaldo, csvDePrecios(op.perfumes()));
  try {
    await escribir(sel, op.perfumes());
  } catch (e) {
    console.error('No se pudieron guardar los precios:', e);
    toast('No se pudieron guardar los precios. Revisa tu conexión e intenta otra vez.', 'error');
    contar();
    return;
  }
  cerrar();
  if (op.alGuardar) op.alGuardar();
  if (!window.Swal) { toast(`Listo: ${plural(n, 'precio', 'precios')} guardados`, 'success'); return; }
  const fin = await window.Swal.fire({
    icon: 'success', title: 'Precios guardados',
    html: `${plural(n, 'precio', 'precios')} en ${plural(sel.length, 'perfume', 'perfumes')}.<br><small>Tus precios de antes quedaron en <b>${respaldo}</b> (en Descargas): si algún día quieres regresarlos, impórtalo aquí mismo.</small>`,
    showDenyButton: true, denyButtonText: 'Deshacer', confirmButtonText: 'Listo',
  });
  if (!fin.isDenied) return;
  try {
    await escribir(sel.map(c => ({ ...c, items: itemsDeshacer(c.items) })), op.perfumes());
    if (op.alGuardar) op.alGuardar();
    toast('Listo: los precios quedaron como estaban', 'success');
  } catch (e) {
    console.error('No se pudo deshacer:', e);
    toast(`No se pudo deshacer. Importa ${respaldo} para regresarlos.`, 'error');
  }
}
