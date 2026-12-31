import {
  db, collection, getDocs, addDoc, updateDoc, deleteDoc, doc, getDoc, serverTimestamp,
} from './firebase-config.js';
import { renderSidebar } from '../../admin/sidebar.js?v=2';
import { toast } from './toast.js';
import { imgThumb } from './cloudinary.js';
import { matchSearch, buscarProductos } from './search-engine.js?v=3';
import { parsearRespuesta } from './ia-perfume.js';
import { construirPromptCompleto, interpretarCompleto, referenciasDe } from './ia-completos.js';
import { datosDesdeDecant, decantQueCoincide, tamanosDe } from './completo-decant.js?v=2';
import { iniciarRapido } from './completos-rapido.js?v=2';
import { configEntrega, textoCosto, nuevaZonaId, guardableEntrega } from './entregas.js';

renderSidebar('perfumes-completos');

const CLOUD_NAME = 'dxo761td7';
const UPLOAD_PRESET = 'FITOSCENTS-DECANTS';
const COL = 'perfumes_completos';

let items = [];
let imgMode = 'url';
let currentTab = 'rapido';
let cfgEntrega = configEntrega(undefined);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Cargar datos ──────────────────────────────────────────
async function load() {
  const [snap, tienda] = await Promise.all([
    getDocs(collection(db, COL)),
    getDoc(doc(db, 'config', 'tienda')).catch(() => null),
  ]);
  items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (tienda?.exists?.()) cfgEntrega = configEntrega(tienda.data().entregaCompletos);
  renderTable();
  rapido.mostrar();
  ligarConDecants();
}

// ── Todos mis perfumes: prender o apagar la botella completa de cada decant ──
const rapido = iniciarRapido({
  cont: document.getElementById('rapido'),
  cargar: () => cargarDecants(),
  fichas: () => items,
  buscar: () => document.getElementById('search').value,
  editarFicha: id => window.edit(id),
  guardarFicha: async (id, cambios) => {
    const p = items.find(x => x.id === id);
    try {
      await updateDoc(doc(db, COL, id), { ...cambios, actualizadoEn: serverTimestamp() });
      Object.assign(p, cambios);
      renderTable();
    } catch (e) { toast('No se pudo cambiar: ' + e.message, 'error'); }
  },
});

// ── Decants: la misma colección de la tienda. Se lee una vez por visita
// (solo si se usa: al dar de alta, al buscar o para ligar botellas viejas).
let decantsPromesa = null;
function cargarDecants() {
  if (!decantsPromesa) {
    decantsPromesa = getDocs(collection(db, 'perfumes'))
      .then(snap => snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(d => d.nombre)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
      .catch(e => { decantsPromesa = null; throw e; });
  }
  return decantsPromesa;
}

/**
 * Las botellas que ya tenías no sabían cuál es su decant. La primera vez se
 * ligan solas por nombre y marca; a las que no tienen decant se les guarda
 * decantId: '' para no volver a buscar en cada visita.
 */
async function ligarConDecants() {
  const sinRevisar = items.filter(p => p.decantId === undefined);
  if (!sinRevisar.length) return;
  try {
    const decants = await cargarDecants();
    let ligadas = 0;
    for (const p of sinRevisar) {
      const d = decantQueCoincide(p, decants);
      p.decantId = d ? d.id : '';
      if (d) ligadas++;
      await updateDoc(doc(db, COL, p.id), { decantId: p.decantId });
    }
    renderTable();
    rapido.pintar();
    if (ligadas) toast(`Ligué ${ligadas} botella${ligadas !== 1 ? 's' : ''} con su decant: ya salen en su página`, 'success');
  } catch (e) {
    console.warn('No se pudieron ligar las botellas con sus decants:', e);
  }
}

// ── Render tabla ──────────────────────────────────────────
window.renderTable = function () {
  const q   = document.getElementById('search').value.toLowerCase();
  const gen = document.getElementById('f-genero').value;
  const con = document.getElementById('f-concentracion').value;
  const dis = document.getElementById('f-disponibilidad').value;

  const filtered = items.filter(p => {
    const txt = `${p.nombre} ${p.marca}`.toLowerCase();
    const isAgotado = p.disponibilidad === 'agotado';
    const isActivo = p.activo !== false;

    if (currentTab !== 'archivados') {
      if (!isActivo || isAgotado) return false;
    } else {
      if (isActivo && !isAgotado) return false;
    }

    return (!q || txt.includes(q))
        && (!gen || p.genero === gen)
        && (!con || p.concentracion === con)
        && (!dis || p.disponibilidad === dis);
  });

  if (currentTab === 'rapido') rapido.pintar();
  document.getElementById('count-label').textContent = `${filtered.length} perfume${filtered.length !== 1 ? 's' : ''}`;

  const tbody = document.getElementById('tbody');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--text-muted,#888)"><i class="bi bi-bag-heart" style="font-size:28px;display:block;margin-bottom:8px"></i>No se encontraron perfumes completos</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(p => {
    const precios = buildPreciosHTML(p);
    const dispClass = p.disponibilidad === 'en-stock' ? 'en-stock' : p.disponibilidad === 'bajo-pedido' ? 'bajo-pedido' : p.disponibilidad === 'preguntar' ? 'preguntar' : 'agotado';
    const dispLabel = p.disponibilidad === 'en-stock' ? '<i class="bi bi-check-circle-fill"></i> En Stock' : p.disponibilidad === 'bajo-pedido' ? '<i class="bi bi-clock"></i> Bajo Pedido' : p.disponibilidad === 'preguntar' ? '<i class="bi bi-chat-dots"></i> Que pregunten' : '<i class="bi bi-x-circle-fill"></i> Agotado';
    const archiveBtn = p.activo !== false
      ? `<button class="btn btn-sm btn-outline" onclick="toggleActivo('${p.id}', false)" title="Archivar (Ocultar)"><i class="bi bi-eye-slash"></i></button>`
      : `<button class="btn btn-sm btn-outline" style="color:var(--accent)" onclick="toggleActivo('${p.id}', true)" title="Desarchivar (Mostrar)"><i class="bi bi-eye"></i></button>`;
    const ligado = p.decantId ? ' <i class="bi bi-link-45deg" style="color:var(--accent)" title="Ligado a su decant: sale en su página"></i>' : '';

    return `<tr>
      <td><img src="${p.imagen ? imgThumb(p.imagen) : ''}" loading="lazy" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;background:#222" onerror="this.src=''"></td>
      <td style="font-weight:500">${esc(p.nombre || '—')}${ligado}</td>
      <td>${esc(p.marca || '—')}</td>
      <td><span class="concentracion-badge">${esc(p.concentracion || '—')}</span></td>
      <td>${esc(p.genero || '—')}</td>
      <td><button class="stock-badge ${dispClass} disp-btn" onclick="cambiarDisponibilidad('${p.id}')" title="Toca para cambiar">${dispLabel}</button></td>
      <td style="font-size:12px">${precios}</td>
      <td>
        <div style="display:flex;gap:4px">
          ${archiveBtn}
          <button class="btn btn-sm btn-outline" onclick='edit(${JSON.stringify(p.id)})'><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline" style="color:#ef4444" onclick='remove(${JSON.stringify(p.id)})'><i class="bi bi-trash"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('');
};

function buildPreciosHTML(p) {
  return tamanosDe(p)
    .map(t => `<span style="white-space:nowrap">${t.ml}ml: ${t.precio ? `$${t.precio.toLocaleString()}` : 'sin precio'}</span>`)
    .join('<br>') || '—';
}

// ── Tamaño y precio: tocas el tamaño y aparece su precio ──
// El precio es opcional: sin él, la tienda dice "Pregunta disponibilidad".
const TALLAS_RAPIDAS = [30, 50, 75, 100, 125, 200];
let tallasSel = new Map();   // ml → precio (texto del input)

function pintarTallas() {
  const mls = [...new Set([...TALLAS_RAPIDAS, ...tallasSel.keys()])].sort((a, b) => a - b);
  document.getElementById('pc-tallas').innerHTML = mls.map(ml =>
    `<button type="button" class="pc-talla${tallasSel.has(ml) ? ' on' : ''}" data-talla="${ml}" aria-pressed="${tallasSel.has(ml)}">${ml} ml</button>`
  ).join('') + '<button type="button" class="pc-talla otro" data-talla="otro">Otro…</button>';
  const elegidas = [...tallasSel.keys()].sort((a, b) => a - b);
  document.getElementById('pc-precios').innerHTML = elegidas.length
    ? elegidas.map(ml => `<div class="pc-precio-fila"><b>${ml} ml</b>
        <div class="pc-precio-input"><span>$</span><input class="form-control" type="number" min="0" inputmode="numeric" id="px${ml}" data-precio="${ml}" placeholder="Precio (opcional)" value="${esc(tallasSel.get(ml))}"></div></div>`).join('')
    : '<div class="pc-precios-vacio">Toca el tamaño de la botella.</div>';
}

/** Pone el precio de una talla (la marca si no estaba). */
function ponerPrecio(ml, valor, { soloSiVacio = false } = {}) {
  ml = Number(ml);
  if (soloSiVacio && tallasSel.get(ml)) return false;
  tallasSel.set(ml, String(valor));
  pintarTallas();
  const inp = document.getElementById(`px${ml}`);
  if (inp) { inp.classList.remove('ia-lleno'); void inp.offsetWidth; inp.classList.add('ia-lleno'); }
  return true;
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-talla]');
  if (!b) return;
  if (b.dataset.talla === 'otro') {
    const r = await Swal.fire({
      title: '¿De cuántos ml es la botella?', input: 'number',
      inputAttributes: { min: 1, step: 1, inputmode: 'numeric' }, inputPlaceholder: 'ej. 90',
      showCancelButton: true, confirmButtonText: 'Agregar', cancelButtonText: 'Cancelar',
      inputValidator: v => (Number(v) > 0 ? undefined : 'Escribe los mililitros'),
    });
    if (!r.isConfirmed) return;
    const ml = Math.round(Number(r.value));
    if (!tallasSel.has(ml)) tallasSel.set(ml, '');
    pintarTallas();
    document.getElementById(`px${ml}`)?.focus();
    return;
  }
  const ml = Number(b.dataset.talla);
  if (tallasSel.has(ml)) tallasSel.delete(ml); else tallasSel.set(ml, '');
  pintarTallas();
  if (tallasSel.has(ml)) document.getElementById(`px${ml}`)?.focus();
});
document.addEventListener('input', e => {
  const inp = e.target.closest('[data-precio]');
  if (inp) tallasSel.set(Number(inp.dataset.precio), inp.value);
});

// ── Entrega y pago de esta botella: todo marcado; lo desmarcado se guarda
// como excepción (una zona nueva les llega a todas) ──────
let sinZonas = new Set();
let sinPagos = new Set();

function pintarEntregaBotella() {
  const chip = (tipo, id, on, texto, extra, icono) =>
    `<button type="button" class="pc-chip${on ? ' on' : ''}" data-${tipo}="${esc(id)}" aria-pressed="${on}">
      <i class="bi ${on ? 'bi-check-circle-fill' : 'bi-circle'}"></i>${icono ? `<i class="bi ${icono}"></i>` : ''}<span>${esc(texto)}</span>${extra ? `<small>${esc(extra)}</small>` : ''}</button>`;
  document.getElementById('pc-zonas').innerHTML = cfgEntrega.zonas.length
    ? cfgEntrega.zonas.map(z => chip('zona', z.id, !sinZonas.has(z.id), z.nombre, textoCosto(z.costo))).join('')
    : '<span class="pc-precios-vacio">Sin zonas: agrégalas en "Editar zonas y pagos".</span>';
  document.getElementById('pc-pagos').innerHTML = cfgEntrega.pagos
    .map(p => chip('pago', p.id, !sinPagos.has(p.id), p.nombre, '', p.icono)).join('');
}

document.addEventListener('click', e => {
  const z = e.target.closest('[data-zona]');
  const p = e.target.closest('[data-pago]');
  if (!z && !p) return;
  const set = z ? sinZonas : sinPagos;
  const id = z ? z.dataset.zona : p.dataset.pago;
  if (set.has(id)) set.delete(id); else set.add(id);
  pintarEntregaBotella();
});

// ── Modal ─────────────────────────────────────────────────
window.openModal = function (id = null) {
  const p = id ? items.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = p ? 'Editar Perfume' : 'Nuevo Perfume Completo';
  document.getElementById('p-id').value           = p?.id || '';
  document.getElementById('p-nombre').value       = p?.nombre || '';
  document.getElementById('p-marca').value        = p?.marca || '';
  document.getElementById('p-concentracion').value = p?.concentracion || '';
  document.getElementById('p-genero').value       = p?.genero || '';
  document.getElementById('p-salida').value       = p?.notasSalida || '';
  document.getElementById('p-corazon').value      = p?.notasCorazon || '';
  document.getElementById('p-fondo').value        = p?.notasFondo || '';
  document.getElementById('p-ocasion').value      = p?.ocasion || '';
  document.getElementById('p-longevidad').value   = p?.longevidad || '';
  document.getElementById('p-proyeccion').value   = p?.proyeccion || '';
  document.getElementById('p-disponibilidad').value = p?.disponibilidad || 'en-stock';
  document.getElementById('p-tiempo').value       = p?.tiempoEstimado || '';
  document.getElementById('p-desc').value         = p?.descripcion || '';
  document.getElementById('p-img-url').value      = p?.imagen || '';
  document.getElementById('p-activo').checked     = p?.activo !== false;
  document.getElementById('pc-mas').open = false;

  // Tamaño: los que ya tiene; en uno nuevo, 100 ml (casi todas son de 100).
  tallasSel = p
    ? new Map(tamanosDe(p).map(t => [t.ml, t.precio ? String(t.precio) : '']))
    : new Map([[100, '']]);
  pintarTallas();

  sinZonas = new Set(p?.sinZonas || []);
  sinPagos = new Set(p?.sinPagos || []);
  pintarEntregaBotella();

  document.getElementById('preview-img').src = p?.imagen || '';
  document.getElementById('preview-wrap').style.display = p?.imagen ? 'block' : 'none';

  document.getElementById('foto-buscar').value = '';
  document.getElementById('dec-buscar').value = '';
  document.getElementById('dec-lista').hidden = true;
  mostrarLigado(p?.decantId || '', p);
  const sug = document.getElementById('ia-precios');
  if (sug) { sug.hidden = true; sug.innerHTML = ''; }
  setMode('url');
  toggleTiempo();
  document.getElementById('modal').classList.add('open');
  // En uno nuevo, lo primero es buscar el decant.
  if (!p) {
    cargarDecants().catch(() => {});
    setTimeout(() => document.getElementById('dec-buscar').focus(), 60);
  }
};

window.edit = (id) => openModal(id);

window.closeModal = function () {
  document.getElementById('modal').classList.remove('open');
};

window.toggleTiempo = function () {
  const disp = document.getElementById('p-disponibilidad').value;
  document.getElementById('wrap-tiempo').style.display = disp === 'bajo-pedido' ? 'block' : 'none';
};

// ── Desde mis decants: eliges el decant y la ficha se llena sola ──
/** Enseña "Ligado a tu decant" (o el buscador si no hay decant). */
async function mostrarLigado(decantId, p = null) {
  document.getElementById('p-decant').value = decantId || '';
  const ligado = document.getElementById('pc-ligado');
  document.getElementById('pc-decant').hidden = !!decantId;
  ligado.hidden = !decantId;
  if (!decantId) return;
  const img = document.getElementById('pc-ligado-img');
  const nombre = document.getElementById('pc-ligado-nombre');
  nombre.textContent = [p?.nombre, p?.marca].filter(Boolean).join(' · ');
  img.src = p?.imagen ? imgThumb(p.imagen) : '';
  try {
    const d = (await cargarDecants()).find(x => x.id === decantId);
    if (d && document.getElementById('p-decant').value === decantId) {
      nombre.textContent = [d.nombre, d.marca].filter(Boolean).join(' · ');
      img.src = d.imagen ? imgThumb(d.imagen) : '';
    }
  } catch { /* se queda con el nombre de la botella */ }
}

window.pintarDecants = async function () {
  const lista = document.getElementById('dec-lista');
  const q = document.getElementById('dec-buscar').value.trim();
  if (!q) { lista.hidden = true; lista.innerHTML = ''; return; }
  lista.hidden = false;
  let decants;
  try {
    decants = await cargarDecants();
  } catch {
    lista.innerHTML = '<div class="dec-vacio">No se pudieron cargar tus decants. Intenta de nuevo.</div>';
    return;
  }
  if (document.getElementById('dec-buscar').value.trim() !== q) return;   // ya escribió otra cosa
  const { lista: hallados } = buscarProductos(decants, q, { limite: 6 });
  lista.innerHTML = hallados.length
    ? hallados.map(d => `<button type="button" class="dec-op" data-decant="${esc(d.id)}">
        <img src="${d.imagen ? esc(imgThumb(d.imagen)) : ''}" alt="" loading="lazy">
        <span><b>${esc(d.nombre)}</b><small>${esc([d.marca, d.tipo].filter(Boolean).join(' · '))}</small></span>
        <em>Usar <i class="bi bi-arrow-right"></i></em></button>`).join('')
    : '<div class="dec-vacio">No lo tienes en decant. Escribe el nombre abajo y usa la IA.</div>';
};

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-decant]');
  if (!b) return;
  const d = (await cargarDecants()).find(x => x.id === b.dataset.decant);
  if (d) elegirDecant(d);
});

function elegirDecant(d) {
  const datos = datosDesdeDecant(d);
  // Lo que el decant trae manda; lo que no trae se queda como estaba.
  const poner = (id, v) => { const el = document.getElementById(id); if (el && v) { el.value = v; el.classList.remove('ia-lleno'); void el.offsetWidth; el.classList.add('ia-lleno'); } };
  poner('p-nombre', datos.nombre);
  poner('p-marca', datos.marca);
  poner('p-concentracion', datos.concentracion);
  poner('p-genero', datos.genero);
  poner('p-salida', datos.notasSalida);
  poner('p-corazon', datos.notasCorazon);
  poner('p-fondo', datos.notasFondo);
  poner('p-ocasion', datos.ocasion);
  poner('p-longevidad', datos.longevidad);
  poner('p-proyeccion', datos.proyeccion);
  poner('p-desc', datos.descripcion);
  if (datos.imagen) {
    setMode('url');
    document.getElementById('p-img-url').value = datos.imagen;
    previewUrl();
  }
  document.getElementById('dec-buscar').value = '';
  document.getElementById('dec-lista').hidden = true;
  mostrarLigado(d.id, d);
  toast('Listo: se llenó con tu decant. El precio es opcional.', 'success');
  const primerPrecio = document.querySelector('#pc-precios [data-precio]');
  if (primerPrecio && !primerPrecio.value) primerPrecio.focus();
}

window.desligarDecant = function () {
  mostrarLigado('');
  document.getElementById('dec-buscar').focus();
};

// ── Imagen ────────────────────────────────────────────────
window.setMode = function (mode) {
  imgMode = mode;
  document.getElementById('sec-url').style.display  = mode === 'url'  ? 'block' : 'none';
  document.getElementById('sec-file').style.display = mode === 'file' ? 'block' : 'none';
  document.getElementById('sec-decant').style.display = mode === 'decant' ? 'block' : 'none';
  document.getElementById('btn-url').classList.toggle('active', mode === 'url');
  document.getElementById('btn-file').classList.toggle('active', mode === 'file');
  document.getElementById('btn-decant').classList.toggle('active', mode === 'decant');
  if (mode === 'decant') abrirFotosDecant();
};

// ── Foto de un decant: el mismo perfume ya tiene foto en la tienda; se reusa
// la URL (nada se sube a Cloudinary). Se guarda igual que una URL pegada.
let fotosDecant = null;
async function abrirFotosDecant() {
  const buscar = document.getElementById('foto-buscar');
  if (!buscar.value) buscar.value = document.getElementById('p-nombre').value.trim();
  if (!fotosDecant) {
    document.getElementById('foto-grid').innerHTML = '<div class="foto-vacio">Cargando fotos…</div>';
    try {
      fotosDecant = (await cargarDecants()).filter(d => d.imagen)
        .map(d => ({ nombre: d.nombre || '', marca: d.marca || '', imagen: d.imagen }));
    } catch (e) {
      console.error(e);
      document.getElementById('foto-grid').innerHTML = '<div class="foto-vacio">No se pudieron cargar las fotos.</div>';
      return;
    }
  }
  pintarFotosDecant();
  buscar.focus();
}

window.pintarFotosDecant = function () {
  const grid = document.getElementById('foto-grid');
  if (!fotosDecant) return;
  const q = document.getElementById('foto-buscar').value.trim();
  const actual = document.getElementById('p-img-url').value.trim();
  const lista = (q ? fotosDecant.filter(f => matchSearch(q, f.nombre + ' ' + f.marca)) : fotosDecant).slice(0, 40);
  grid.innerHTML = lista.length
    ? lista.map(f => `<button type="button" class="foto-op${f.imagen === actual ? ' sel' : ''}" data-url="${esc(f.imagen)}">
        <img src="${esc(imgThumb(f.imagen))}" loading="lazy" alt="">
        <span>${esc(f.nombre)}</span>${f.marca ? `<small>${esc(f.marca)}</small>` : ''}
      </button>`).join('')
    : '<div class="foto-vacio">Ningún decant con foto coincide. Prueba con otra palabra.</div>';
};

document.addEventListener('click', e => {
  const op = e.target.closest('.foto-op');
  if (!op) return;
  document.getElementById('p-img-url').value = op.dataset.url;
  previewUrl();
  document.querySelectorAll('.foto-op.sel').forEach(b => b.classList.remove('sel'));
  op.classList.add('sel');
  toast('Foto del decant elegida', 'success');
});

window.previewUrl = function () {
  const url = document.getElementById('p-img-url').value.trim();
  const wrap = document.getElementById('preview-wrap');
  document.getElementById('preview-img').src = url;
  wrap.style.display = url ? 'block' : 'none';
};

window.previewFile = function () {
  const file = document.getElementById('p-img-file').files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    document.getElementById('preview-img').src = e.target.result;
    document.getElementById('preview-wrap').style.display = 'block';
  };
  reader.readAsDataURL(file);
};

async function uploadCloudinary(file) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('upload_preset', UPLOAD_PRESET);
  fd.append('folder', 'perfumes-completos');
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, { method: 'POST', body: fd });
  const json = await res.json();
  return json.secure_url;
}

// ── IA: alta por nombre (botella completa) ────────────────
// Para lo que no tienes en decant. El prompt vive en ia-completos.js (probado).
// Busca en la web: Fragrantica y Parfumo para las notas; Mercado Libre, Amazon
// y Liverpool para el precio.
async function consultarIACompleto(promptText, apiKey) {
  const SITIOS = ['fragrantica.com', 'fragrantica.mx', 'parfumo.com',
    'mercadolibre.com.mx', 'amazon.com.mx', 'liverpool.com.mx'];
  try {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'gpt-5.6',
        input: promptText,
        tools: [{ type: 'web_search', filters: { allowed_domains: SITIOS } }],
      }),
    });
    if (!res.ok) throw new Error(`búsqueda web no disponible (${res.status})`);
    const data = await res.json();
    // Con búsqueda la respuesta trae la llamada de búsqueda y el mensaje: se busca el mensaje.
    const mensaje = (data.output || []).find(o => o.type === 'message');
    const texto = mensaje?.content?.find(c => typeof c.text === 'string')?.text;
    if (!texto) throw new Error('respuesta sin texto');
    return texto;
  } catch (e) {
    console.warn('Sin búsqueda web, se usa la consulta normal:', e.message);
    toast('Sin búsqueda web: revisa bien los precios', 'info');
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: promptText }],
        temperature: 0.1,
        response_format: { type: 'json_object' },
      }),
    });
    if (!res.ok) throw new Error(`OpenAI respondió ${res.status} ${res.statusText}`);
    const data = await res.json();
    return data.choices[0].message.content;
  }
}

// Sugerencia de precio: se muestra debajo de las tallas con "Usar" por talla.
let sugerenciaIA = {};
const pesos = n => '$' + Number(n).toLocaleString('es-MX');
function pintarSugerenciaPrecios(ia) {
  const box = document.getElementById('ia-precios');
  if (!box) return;
  sugerenciaIA = ia.precios;
  const filas = Object.entries(ia.precios).map(([ml, v]) => `
    <div class="ia-precio-fila">
      <b>${ml} ml</b>
      <span>${v.mercado ? `Mercado ≈ ${pesos(v.mercado)}` : 'Mercado: sin dato'}</span>
      <span class="ia-sug">Sugerido ${pesos(v.sugerido)}</span>
      <button type="button" class="btn btn-outline btn-sm" data-usar-precio="${ml}">Usar</button>
    </div>`).join('');
  const fuera = ia.descartados.map(d => `${d.ml} ml (${d.razon})`).join(', ');
  const duda = ia.confianza === 'baja' ? ' <em>· poco segura, verifícalo</em>' : '';
  box.innerHTML = filas
    ? `<div class="ia-precios-tit"><i class="bi bi-stars"></i> Precio sugerido por la IA${duda}</div>${filas}${fuera ? `<small>Descartado: ${fuera}</small>` : ''}`
    : `<div class="ia-precios-tit"><i class="bi bi-stars"></i> La IA no encontró un precio confiable${fuera ? ` (descartado: ${fuera})` : ''}. Ponlo tú.</div>`;
  box.hidden = false;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-usar-precio]');
  if (!b) return;
  const v = sugerenciaIA[b.dataset.usarPrecio];
  if (v) ponerPrecio(b.dataset.usarPrecio, v.sugerido);
});

document.getElementById('btn-ia-name')?.addEventListener('click', async () => {
  const nombre = document.getElementById('p-nombre').value.trim();
  if (!nombre) { toast('Por favor, escribe el nombre del perfume primero.', 'warning'); return; }
  const apiKey = localStorage.getItem('gemini_api_key');
  if (!apiKey) { toast('Configura tu API Key en Ajustes para usar la IA.', 'warning'); return; }

  const btn = document.getElementById('btn-ia-name');
  btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
  btn.disabled = true;
  toast('Buscando el perfume y su precio en México…', 'info');

  try {
    const conc = [...document.getElementById('p-concentracion').options]
      .filter(o => o.value).map(o => ({ value: o.value, text: o.text }));
    const marcaEscrita = document.getElementById('p-marca').value.trim();
    const idActual = document.getElementById('p-id').value;
    const prompt = construirPromptCompleto({
      nombre,
      marcaPista: marcaEscrita,
      concentraciones: conc.map(o => o.value),
      referencias: referenciasDe(items.filter(x => x.id !== idActual)),
    });
    const ia = interpretarCompleto(parsearRespuesta(await consultarIACompleto(prompt, apiKey)), { concentraciones: conc });

    const poner = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
    if (!marcaEscrita) poner('p-marca', ia.marca);   // la marca que escribiste se respeta
    poner('p-genero', ia.genero);
    poner('p-concentracion', ia.concentracion);
    poner('p-salida', ia.salida);
    poner('p-corazon', ia.corazon);
    poner('p-fondo', ia.fondo);
    poner('p-ocasion', ia.ocasion);
    poner('p-longevidad', ia.longevidad);
    poner('p-proyeccion', ia.proyeccion);
    poner('p-desc', ia.desc);

    // Precios: en un perfume nuevo se llenan los tamaños marcados que estén
    // vacíos; al editar no se toca ninguno (un precio vacío = no se vende).
    let llenadas = 0;
    if (!idActual) {
      for (const [ml, v] of Object.entries(ia.precios)) {
        if (tallasSel.has(Number(ml)) && ponerPrecio(ml, v.sugerido, { soloSiVacio: true })) llenadas++;
      }
    }
    pintarSugerenciaPrecios(ia);

    if (ia.confianza === 'baja') toast('La IA no está segura de este perfume: revisa notas y precios.', 'warning');
    else toast(llenadas ? 'Ficha lista. Revisa el precio sugerido antes de guardar.' : 'Ficha lista.', 'success');
  } catch (e) {
    console.error('IA completos:', e);
    toast('Error al consultar la IA: ' + e.message, 'error');
  } finally {
    btn.innerHTML = '<i class="bi bi-magic"></i> IA';
    btn.disabled = false;
  }
});

// ── Guardar ───────────────────────────────────────────────
window.save = async function () {
  const btn = document.getElementById('btn-save');
  const nombre = document.getElementById('p-nombre').value.trim();
  const marca  = document.getElementById('p-marca').value.trim();
  const conc   = document.getElementById('p-concentracion').value;
  const genero = document.getElementById('p-genero').value;
  const disp   = document.getElementById('p-disponibilidad').value;

  // Solo lo indispensable: lo demás frenaba dar de alta una botella.
  if (!nombre || !marca) {
    toast('Pon al menos el nombre y la marca', 'error');
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando...';

  try {
    let imagen = document.getElementById('p-img-url').value.trim();
    if (imgMode === 'file') {
      const file = document.getElementById('p-img-file').files[0];
      if (file) imagen = await uploadCloudinary(file);
    }

    const precios = {};
    tallasSel.forEach((v, ml) => {
      const n = parseFloat(v);
      if (n > 0) precios[`px${ml}`] = n;
    });

    // Sin decant elegido: si hay uno con el mismo nombre y marca, se liga solo.
    let decantId = document.getElementById('p-decant').value;
    if (!decantId) {
      try { decantId = decantQueCoincide({ nombre, marca }, await cargarDecants())?.id || ''; } catch { decantId = ''; }
    }

    const data = {
      nombre, marca,
      concentracion: conc,
      genero,
      disponibilidad: disp,
      tiempoEstimado: disp === 'bajo-pedido' ? document.getElementById('p-tiempo').value.trim() : '',
      notasSalida: document.getElementById('p-salida').value.trim(),
      notasCorazon: document.getElementById('p-corazon').value.trim(),
      notasFondo: document.getElementById('p-fondo').value.trim(),
      ocasion: document.getElementById('p-ocasion').value.trim(),
      longevidad: document.getElementById('p-longevidad').value,
      proyeccion: document.getElementById('p-proyeccion').value,
      descripcion: document.getElementById('p-desc').value.trim(),
      decantId,
      sinZonas: [...sinZonas],
      sinPagos: [...sinPagos],
      imagen,
      precios,
      tamanos: [...tallasSel.keys()].sort((a, b) => a - b),
      activo: document.getElementById('p-activo').checked,
      actualizadoEn: serverTimestamp()
    };

    const id = document.getElementById('p-id').value;
    if (id) {
      await updateDoc(doc(db, COL, id), data);
    } else {
      data.creadoEn = serverTimestamp();
      await addDoc(collection(db, COL), data);
    }

    closeModal();
    toast(decantId ? 'Guardado. Ya sale en la página de su decant.' : 'Guardado.', 'success');
    await load();
  } catch (e) {
    console.error(e);
    alert('Error al guardar: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-check2"></i> Guardar';
  }
};

// ── Zonas de entrega y formas de pago (una vez, para todas) ──
let zonasEdit = [];

window.abrirEntrega = function () {
  zonasEdit = cfgEntrega.zonas.map(z => ({ ...z, colonias: z.colonias.join(', ') }));
  pintarEditorZonas();
  document.getElementById('ent-pagos').innerHTML = cfgEntrega.pagos.map(p => `
    <div class="ent-pago"><span><i class="bi ${p.icono}"></i>${esc(p.nombre)}</span>
      <input class="form-control" data-nota-pago="${p.id}" value="${esc(p.nota)}" placeholder="ej. con link de pago"></div>`).join('');
  document.getElementById('modal-entrega').classList.add('open');
};

window.cerrarEntrega = function () {
  document.getElementById('modal-entrega').classList.remove('open');
};

function pintarEditorZonas() {
  document.getElementById('ent-zonas').innerHTML = zonasEdit.map((z, i) => `
    <div class="ent-zona">
      <div class="ent-zona-fila">
        <input class="form-control" data-zona-campo="nombre" data-i="${i}" value="${esc(z.nombre)}" placeholder="Nombre de la zona">
        <div class="ent-costo"><span>$</span><input class="form-control" type="number" min="0" inputmode="numeric" data-zona-campo="costo" data-i="${i}" value="${z.costo ?? ''}" placeholder="Costo extra"></div>
        <button type="button" class="btn btn-sm btn-outline" style="color:#ef4444" onclick="quitarZona(${i})" title="Quitar zona"><i class="bi bi-trash"></i></button>
      </div>
      <textarea class="form-control" data-zona-campo="colonias" data-i="${i}" placeholder="Colonias, separadas por coma">${esc(z.colonias)}</textarea>
      <small>Costo: 0 = sin costo extra · vacío = "según la colonia"</small>
    </div>`).join('') || '<p class="pc-precios-vacio">Sin zonas todavía.</p>';
}

document.addEventListener('input', e => {
  const el = e.target.closest('[data-zona-campo]');
  if (!el) return;
  const z = zonasEdit[Number(el.dataset.i)];
  if (z) z[el.dataset.zonaCampo] = el.value;
});

window.agregarZona = function () {
  zonasEdit.push({ id: nuevaZonaId(zonasEdit), nombre: '', costo: '', colonias: '' });
  pintarEditorZonas();
  document.querySelector(`[data-zona-campo="nombre"][data-i="${zonasEdit.length - 1}"]`)?.focus();
};

window.quitarZona = function (i) {
  zonasEdit.splice(i, 1);
  pintarEditorZonas();
};

window.guardarEntrega = async function () {
  const btn = document.getElementById('btn-entrega');
  const notas = {};
  document.querySelectorAll('[data-nota-pago]').forEach(inp => { notas[inp.dataset.notaPago] = inp.value; });
  const g = guardableEntrega(zonasEdit, notas);
  btn.disabled = true;
  try {
    await updateDoc(doc(db, 'config', 'tienda'), { entregaCompletos: g });
    cfgEntrega = configEntrega(g);
    pintarEntregaBotella();
    cerrarEntrega();
    toast('Zonas y formas de pago guardadas', 'success');
  } catch (e) {
    console.error(e);
    toast('No se pudo guardar: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

// ── Eliminar ──────────────────────────────────────────────
window.remove = async function (id) {
  if (!confirm('¿Eliminar este perfume del catálogo?')) return;
  await deleteDoc(doc(db, COL, id));
  await load();
};

// ── Tab view Switcher & Archive helpers ──────────────────────────────────────
window.setCatalogTab = function (tab) {
  currentTab = tab;

  document.querySelectorAll('[data-tab]').forEach(b => {
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-pressed', b.dataset.tab === tab);
  });
  document.querySelector('.page-body').classList.toggle('solo-rapido', tab === 'rapido');
  renderTable();
};

// Un toque: En stock → Agotado → Bajo pedido → Que pregunten → En stock. Sin abrir el formulario.
const SIGUIENTE_DISP = { 'en-stock': 'agotado', 'agotado': 'bajo-pedido', 'bajo-pedido': 'preguntar', 'preguntar': 'en-stock' };
const NOMBRE_DISP = { 'en-stock': 'En stock', 'agotado': 'Agotado', 'bajo-pedido': 'Bajo pedido', 'preguntar': 'Que pregunten' };
window.cambiarDisponibilidad = async function (id) {
  const p = items.find(x => x.id === id);
  if (!p) return;
  const antes = p.disponibilidad || 'en-stock';
  const despues = SIGUIENTE_DISP[antes] || 'en-stock';
  p.disponibilidad = despues;
  renderTable();
  try {
    await updateDoc(doc(db, COL, id), { disponibilidad: despues, actualizadoEn: serverTimestamp() });
    toast(`${p.nombre}: ${NOMBRE_DISP[despues]}`, 'success');
  } catch (err) {
    p.disponibilidad = antes;
    renderTable();
    toast('No se pudo cambiar: ' + err.message, 'error');
  }
};

window.toggleActivo = async function (id, activo) {
  try {
    await updateDoc(doc(db, COL, id), { activo, actualizadoEn: serverTimestamp() });
    const p = items.find(x => x.id === id);
    if (p) p.activo = activo;
    renderTable();
  } catch (err) {
    console.error(err);
    alert('Error: ' + err.message);
  }
};

load();
