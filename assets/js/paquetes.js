import { db, collection, addDoc, getDocs, getDoc, doc, updateDoc, deleteDoc, onAuthStateChanged }
  from './firebase-config.js';
import { analisisPaquete, relacionTipica, precioSugerido } from './costo-paquetes.js';
import { renderSidebar } from '../../admin/sidebar.js';
// deleteField directo del SDK (la misma versión que firebase-config): así no hay
// que tocar firebase-config.js, que todas las páginas importan sin ?v=.
import { deleteField } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { toast } from './toast.js';
import { auth } from './firebase-config.js';
import '../../admin/auth-guard.js';
import { imgThumb } from './cloudinary.js';
import { matchSearch } from './search-engine.js';
import { TEMPORADAS, datosTemporada } from './temporada.js?v=3';

// Las temporadas que se pueden asignar a un paquete (Ajustes → Temporada enciende una).
document.getElementById('p-temporada')?.insertAdjacentHTML('beforeend',
  Object.values(TEMPORADAS).map(t => `<option value="${t.id}">${t.nombre}</option>`).join(''));

const CLOUDINARY_CLOUD  = 'dxo761td7';
const CLOUDINARY_PRESET = 'FITOSCENTS-DECANTS';
const CLOUDINARY_URL    = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`;

async function uploadToCloudinary(file) {
  const form = new FormData();
  form.append('file', file);
  form.append('upload_preset', CLOUDINARY_PRESET);
  form.append('folder', 'fitoscents/paquetes');
  const res = await fetch(CLOUDINARY_URL, { method: 'POST', body: form });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Error al subir imagen');
  }
  return (await res.json()).secure_url;
}

renderSidebar('paquetes');
if (window.innerWidth <= 768) document.getElementById('menu-btn').style.display = 'flex';

let paquetes = [], perfumes = [], imgMode = 'url';
// Para el costo y la ganancia de cada paquete (costo-paquetes.js).
let costosOp = {}, relacion = 3, perfumesPorId = new Map();
let paqueteItems = []; // List of selected perfumes for the current package

async function loadAll() {
  const [pq, pf, op] = await Promise.all([
    getDocs(collection(db, 'paquetes')),
    getDocs(collection(db, 'perfumes')),
    getDoc(doc(db, 'config', 'costosOperativos')).catch(() => null),
  ]);
  costosOp = op && op.exists() ? op.data() : {};

  perfumes = []; 
  pf.forEach(d => perfumes.push({ id: d.id, ...d.data() }));
  perfumes.sort((a, b) => a.nombre.localeCompare(b.nombre));

  perfumesPorId = new Map(perfumes.map(p => [p.id, p]));
  relacion = relacionTipica(perfumes);

  paquetes = [];
  pq.forEach(d => paquetes.push({ id: d.id, ...d.data() }));
  paquetes.sort((a, b) => a.nombre.localeCompare(b.nombre));

  renderTable();
}

function renderTable() {
  const tbody = document.getElementById('tbody');
  const countLabel = document.getElementById('count-label');
  
  const qEl = document.getElementById('q');
  const q = qEl ? qEl.value.toLowerCase().trim() : '';
  
  const eEl = document.getElementById('f-estado');
  const estado = eEl ? eEl.value : 'todos';
  
  const cEl = document.getElementById('f-cat');
  const cat = cEl ? cEl.value : 'todos';
  
  const oEl = document.getElementById('f-orden');
  const orden = oEl ? oEl.value : 'recientes';

  let f = paquetes.filter(p => {
    if (q && !matchSearch(q, p.nombre)) return false;
    
    if (estado === 'activos' && p.activo === false) return false;
    if (estado === 'ocultos' && p.activo !== false) return false;

    if (cat !== 'todos') {
      const pCat = p.categoria || '';
      if (cat === 'mixto' && pCat !== '') return false;
      if (cat !== 'mixto' && pCat !== cat) return false;
    }
    return true;
  });

  if (orden === 'az') f.sort((a,b) => a.nombre.localeCompare(b.nombre));
  if (orden === 'za') f.sort((a,b) => b.nombre.localeCompare(a.nombre));
  if (orden === 'recientes') f.sort((a,b) => (b.creadoEn || 0) - (a.creadoEn || 0));

  if (countLabel) countLabel.textContent = `${f.length} paquete${f.length !== 1 ? 's' : ''}`;

  if (!f.length) {
    tbody.innerHTML = '<div class="pkg-vacio">No se encontraron paquetes con estos filtros</div>';
    return;
  }

  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  tbody.innerHTML = f.map(p => {
    const items = p.items || [];
    const marcados = items.map(i => {
      const sub = perfumes.find(x => x.id === i.id || x.nombre === i.nombre);
      return { ...i, agotado: !!(sub && sub.estadoStock === 'agotado') };
    });
    const nAgotados = marcados.filter(i => i.agotado).length;
    const disponibles = items.length - nAgotados;
    const agotado = items.length > 0 && (p.esSorpresa
      ? disponibles < 1
      : p.esPersonalizable
      ? disponibles < (p.maxSeleccion || 3)
      : nAgotados > 0);

    const precios = p.precios
      ? Object.entries(p.precios).filter(([, v]) => v > 0).sort(([a], [b]) => +a - +b)
      : (p.ml ? [[p.ml, p.precio]] : []);

    const tipo = p.esSorpresa
      ? `Sorpresa entre ${items.length} ${items.length === 1 ? 'perfume' : 'perfumes'}${p.precioExtra ? ` · $${p.precioExtra} como extra` : ''}`
      : p.esPersonalizable
      ? `Elige ${p.maxSeleccion || 3} de ${items.length}`
      : `${items.length} ${items.length === 1 ? 'fragancia' : 'fragancias'} fijas`;

    const estado = agotado
      ? '<span class="badge badge-danger" style="align-self:flex-start">No se puede armar</span>'
      : (p.activo === false ? '<span class="badge badge-warning" style="align-self:flex-start"><i class="bi bi-eye-slash"></i> Oculto</span>' : '');

    return `
    <article class="pkg ${p.activo === false ? 'pkg-off' : ''}">
      <div class="pkg-top">
        <div class="pkg-img">${p.imagen ? `<img src="${imgThumb(p.imagen)}" alt="" loading="lazy">` : '<i class="bi bi-box2-heart"></i>'}</div>
        <div class="pkg-info">
          <strong>${esc(p.nombre)}</strong>
          <span class="pkg-sub">${tipo}</span>
          ${estado}
          ${p.temporada ? `<span class="badge badge-temporada"><i class="bi ${datosTemporada(p.temporada).icono}"></i> ${datosTemporada(p.temporada).nombre}</span>` : ''}
          ${p.esSorpresa ? '<span class="badge badge-sorpresa"><i class="bi bi-question-diamond-fill"></i> Sorpresa</span>' : ''}
        </div>
        <div class="pkg-acc">
          <button class="btn-icon" onclick="edit('${p.id}')" title="Editar"><i class="bi bi-pencil"></i></button>
          <button class="btn-icon" onclick="toggleV('${p.id}', ${p.activo !== false})" title="${p.activo !== false ? 'Ocultar' : 'Mostrar'}" style="color:${p.activo !== false ? 'var(--text-muted)' : '#22c55e'}"><i class="bi ${p.activo !== false ? 'bi-eye-slash' : 'bi-eye'}"></i></button>
          <button class="btn-icon" onclick="del('${p.id}', '${esc(p.nombre).replace(/'/g, '&#39;')}')" title="Eliminar" style="color:#ef4444"><i class="bi bi-trash"></i></button>
        </div>
      </div>
      ${precios.length ? `<div class="pkg-precios">${precios.map(([ml, v]) => `<span class="pkg-precio">${ml} ml<b>$${v}</b></span>`).join('')}</div>` : ''}
      ${p.esSorpresa ? '' : gananciaEnLista(p)}
      ${items.length ? `
      <details class="pkg-items">
        <summary><i class="bi bi-chevron-down"></i> Ver fragancias${nAgotados ? ` · <span style="color:#ef4444">${nAgotados} agotada${nAgotados > 1 ? 's' : ''}</span>` : ''}</summary>
        <ul>${marcados.map(i => `<li class="${i.agotado ? 'ago' : ''}">${esc(i.nombre)}</li>`).join('')}</ul>
      </details>` : ''}
    </article>`;
  }).join('');
}

window.setMode = (m) => {
  imgMode = m;
  document.getElementById('sec-url').style.display = m === 'url' ? 'block' : 'none';
  document.getElementById('sec-file').style.display = m === 'file' ? 'block' : 'none';
  document.getElementById('btn-url').classList.toggle('active', m === 'url');
  document.getElementById('btn-file').classList.toggle('active', m === 'file');
};

window.previewUrl = () => {
  const ds = localStorage.getItem('adminDataSaver') === '1';
  const url = document.getElementById('p-img-url').value.trim();
  if (ds) {
    document.getElementById('preview-wrap').style.display = 'none';
    return;
  }
  document.getElementById('preview-img').src = url;
  document.getElementById('preview-wrap').style.display = url ? 'block' : 'none';
};

window.previewFile = () => {
  const ds = localStorage.getItem('adminDataSaver') === '1';
  const f = document.getElementById('p-img-file').files[0];
  if (!f) return;
  if (ds) {
    document.getElementById('preview-wrap').style.display = 'none';
    return;
  }
  const r = new FileReader();
  r.onload = e => {
    document.getElementById('preview-img').src = e.target.result;
    document.getElementById('preview-wrap').style.display = 'block';
  };
  r.readAsDataURL(f);
};

/**
 * Deja el formulario en blanco.
 *
 * Lo usan tanto "Nuevo" como "Editar": antes sólo limpiaba el alta, y al
 * editar sobrevivían restos del paquete anterior —el texto del buscador de
 * perfumes y, peor, el archivo de imagen ya elegido, que podía terminar
 * subiéndose al paquete equivocado—.
 */
function limpiarFormulario() {
  document.getElementById('p-id').value = '';
  document.getElementById('p-nombre').value = '';
  ['3','5','10'].forEach(k => document.getElementById('px'+k).value = '');
  document.getElementById('p-cat').value = '';
  document.getElementById('p-desc').value = '';
  document.getElementById('p-activo').checked = true;
  document.getElementById('p-temporada').value = '';
  document.getElementById('p-sorpresa').checked = false;
  document.getElementById('p-precio-extra').value = '';
  window.toggleSorpresa();

  document.getElementById('p-personalizable').checked = false;
  document.getElementById('p-max-sel').value = '';
  window.togglePersonalizable();

  paqueteItems = [];
  renderPaqueteItems();

  // Imagen: modo, URL y archivo. Si el archivo no se limpia, al guardar otro
  // paquete se sube la foto que quedó seleccionada la vez anterior.
  setMode('url');
  document.getElementById('p-img-url').value = '';
  document.getElementById('p-img-file').value = '';
  document.getElementById('preview-img').src = '';
  document.getElementById('preview-wrap').style.display = 'none';

  // Buscador de perfumes y su lista de sugerencias.
  const buscador = document.getElementById('search-perfume');
  if (buscador) buscador.value = '';
  const sug = document.getElementById('sugerencias-box');
  if (sug) sug.style.display = 'none';
}

window.openModal = () => {
  limpiarFormulario();
  document.getElementById('modal-title').textContent = 'Nuevo Paquete';
  document.getElementById('modal').classList.add('open');
};

window.closeModal = () => {
  document.getElementById('modal').classList.remove('open');
  document.getElementById('sugerencias-box').style.display = 'none';
};

window.edit = (id) => {
  const p = paquetes.find(x => x.id === id);
  if (!p) return;

  // Partir de cero antes de cargar: así no queda nada del paquete anterior.
  limpiarFormulario();

  document.getElementById('p-id').value = p.id;
  document.getElementById('p-nombre').value = p.nombre;

  if (p.precios) {
    ['3','5','10'].forEach(k => { document.getElementById('px'+k).value = p.precios[k] || ''; });
  } else if (p.ml && p.precio) {
    const mlStr = String(p.ml);
    const input = document.getElementById('px' + mlStr);
    if (input) input.value = p.precio;
  }
  
  document.getElementById('p-cat').value = p.categoria || '';
  document.getElementById('p-desc').value = p.descripcion || '';
  document.getElementById('p-activo').checked = p.activo !== false;
  document.getElementById('p-temporada').value = TEMPORADAS[p.temporada] ? p.temporada : '';
  document.getElementById('p-sorpresa').checked = p.esSorpresa === true;
  document.getElementById('p-precio-extra').value = p.precioExtra || '';
  window.toggleSorpresa();
  
  document.getElementById('p-personalizable').checked = p.esPersonalizable === true;
  document.getElementById('p-max-sel').value = p.maxSeleccion || '';
  window.togglePersonalizable();
  
  paqueteItems = [...(p.items || [])];
  renderPaqueteItems();

  if (p.imagen) {
    setMode('url');
    document.getElementById('p-img-url').value = p.imagen;
    previewUrl();
  } else {
    document.getElementById('preview-wrap').style.display = 'none';
  }
  
  document.getElementById('modal-title').textContent = 'Editar Paquete';
  document.getElementById('modal').classList.add('open');
};

window.toggleSorpresa = () => {
  const sorpresa = document.getElementById('p-sorpresa').checked;
  if (sorpresa && document.getElementById('p-personalizable').checked) {
    document.getElementById('p-personalizable').checked = false;
    window.togglePersonalizable();
  }
  document.getElementById('sorpresa-options').hidden = !sorpresa;
  document.getElementById('lbl-perfumes').textContent = sorpresa
    ? 'Caldero: perfumes de los que sale la sorpresa *'
    : (document.getElementById('p-personalizable').checked ? 'Opciones disponibles para el cliente *' : 'Perfumes incluidos en el paquete *');
};

window.togglePersonalizable = () => {
  const isPers = document.getElementById('p-personalizable').checked;
  if (isPers && document.getElementById('p-sorpresa')?.checked) {
    document.getElementById('p-sorpresa').checked = false;
    document.getElementById('sorpresa-options').hidden = true;
  }
  document.getElementById('pers-options').style.display = isPers ? 'block' : 'none';
  document.getElementById('lbl-perfumes').textContent = isPers ? 'Opciones disponibles para el cliente *' : 'Perfumes incluidos en el paquete *';
};

// ── Lógica de búsqueda y agregado de perfumes ──
const searchInput = document.getElementById('search-perfume');
const sugBox = document.getElementById('sugerencias-box');
const sugList = document.getElementById('sugerencias-list');

searchInput.addEventListener('input', () => {
  const q = searchInput.value.toLowerCase().trim();
  if (!q) {
    sugBox.style.display = 'none';
    return;
  }
  
  // Los que ya están en el paquete no se ofrecen: sólo estorbaban, porque
  // al elegirlos lo único que pasaba era un aviso de "ya está agregado".
  const yaEnPaquete = new Set(paqueteItems.map(i => i.id));
  const coincidencias = perfumes.filter(p =>
    p.activo !== false && matchSearch(q, p.nombre + ' ' + (p.marca || '')));
  // Se recorta a 10 después de descartar, para no perder resultados válidos.
  const matches = coincidencias.filter(p => !yaEnPaquete.has(p.id)).slice(0, 10);

  if (matches.length === 0) {
    // Distinguir "no hay" de "ya los tienes todos" evita que parezca un error.
    const mensaje = coincidencias.length
      ? 'Ya agregaste todos los que coinciden'
      : 'No se encontraron perfumes';
    sugList.innerHTML = `<div style="padding:10px;text-align:center;color:var(--text-faint);font-size:13px;">${mensaje}</div>`;
  } else {
    sugList.innerHTML = matches.map(p => `
      <div class="sug-item" onclick="addPerfumeToPaquete('${p.id}')">
        <div style="width:32px;height:32px;border-radius:4px;background:var(--bg-card2);overflow:hidden;flex-shrink:0;">
          ${p.imagen ? `<img src="${imgThumb(p.imagen)}" style="width:100%;height:100%;object-fit:cover">` : ''}
        </div>
        <div style="flex:1;">
          <div style="font-size:13px;font-weight:600;">${p.nombre}</div>
          <div style="font-size:11px;color:var(--text-muted);">${p.marca || ''}</div>
        </div>
      </div>
    `).join('');
  }
  sugBox.style.display = 'block';
});

// Ocultar sugerencias al hacer clic fuera
document.addEventListener('click', (e) => {
  if (e.target !== searchInput && !sugBox.contains(e.target)) {
    sugBox.style.display = 'none';
  }
});

window.addPerfumeToPaquete = (id) => {
  const p = perfumes.find(x => x.id === id);
  if (!p) return;
  
  if (paqueteItems.find(x => x.id === id)) {
    toast('Este perfume ya está en el paquete', 'info');
    return;
  }
  
  paqueteItems.push({
    id: p.id,
    nombre: p.nombre,
    marca: p.marca || '',
    imagen: p.imagen || ''
  });
  
  searchInput.value = '';
  sugBox.style.display = 'none';
  renderPaqueteItems();
};

window.removePerfumeFromPaquete = (idx) => {
  paqueteItems.splice(idx, 1);
  renderPaqueteItems();
};

// ── Costo y ganancia (costo-paquetes.js) ───────────────────────────
const claseMargen = m => (m < 35 ? 'bajo' : m < 45 ? 'medio' : 'bueno');
const escA = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Una línea por paquete: "5 ml ganas $101 (53%)" y el aviso si algún costo no era confiable. */
function gananciaEnLista(p) {
  const a = analisisPaquete(p, perfumesPorId, { costosOp, relacion });
  if (!a.tallas.length) return '';
  const aviso = (a.dudosos.length
    ? `<span class="pkg-dudoso" title="${escA(a.dudosos.map(d => `${d.nombre}: ${d.motivo}`).join('\n'))}"><i class="bi bi-exclamation-circle"></i> ${a.dudosos.length} costo${a.dudosos.length > 1 ? 's' : ''} estimado${a.dudosos.length > 1 ? 's' : ''}</span>` : '')
    + (a.sinCosto.length
    ? `<span class="pkg-dudoso" title="Se calculó con el promedio de los demás: ${escA(a.sinCosto.join(', '))}"><i class="bi bi-question-circle"></i> ${a.sinCosto.length} sin costo</span>` : '');
  return `<div class="pkg-ganancia">${a.tallas.map(t => `<span class="pkg-gana ${claseMargen(t.margen)}" title="Te cuesta ≈ $${t.costo}${t.costoPeor > t.costo ? ` (hasta $${t.costoPeor} si eligen los más caros)` : ''} · sueltos saldrían $${t.sueltos} (${t.descuentoPct}% de descuento)">${t.talla} ml ganas <b>$${t.ganancia}</b> (${t.margen}%)</span>`).join('')}${aviso}</div>`;
}

/** En el formulario: cuánto cuesta, cuánto ganas y un precio sugerido, mientras lo armas. */
function pintarAnalisisForm() {
  const box = document.getElementById('pkg-analisis');
  if (!box) return;
  const pq = {
    items: paqueteItems,
    precios: { 3: +document.getElementById('px3').value || 0, 5: +document.getElementById('px5').value || 0, 10: +document.getElementById('px10').value || 0 },
    esPersonalizable: document.getElementById('p-personalizable').checked,
    maxSeleccion: +document.getElementById('p-max-sel').value || 3,
    esSorpresa: !!document.getElementById('p-sorpresa')?.checked,
  };
  if (pq.esSorpresa || !paqueteItems.length) { box.innerHTML = ''; return; }
  // Para sugerir precio también en los tamaños que aún están en 0.
  const conPrecio = { ...pq, precios: { 3: pq.precios[3] || 1, 5: pq.precios[5] || 1, 10: pq.precios[10] || 1 } };
  const a = analisisPaquete(conPrecio, perfumesPorId, { costosOp, relacion });
  if (!a.tallas.length) { box.innerHTML = ''; return; }
  const sinInsumos = !(+costosOp.botella || +costosOp.etiqueta || +costosOp.bolsa);
  box.innerHTML = `<table class="pkg-tabla">
    <thead><tr><th></th><th>Sueltos</th><th>Te cuesta</th><th>Tu precio</th><th>Ganas</th><th>Sugerido</th></tr></thead>
    <tbody>${a.tallas.map(t => {
      const precio = pq.precios[t.talla];
      const gana = precio - t.costo;
      const margen = precio ? Math.round((gana / precio) * 100) : 0;
      const sug = precioSugerido(t);
      return `<tr><td>${t.talla} ml</td><td>$${t.sueltos}</td>
        <td>$${t.costo}${t.costoPeor > t.costo ? `<small> a $${t.costoPeor}</small>` : ''}</td>
        <td>${precio ? `$${precio}<small> −${Math.round((1 - precio / t.sueltos) * 100)}%</small>` : '—'}</td>
        <td class="${precio ? claseMargen(margen) : ''}">${precio ? `$${gana} (${margen}%)` : '—'}</td>
        <td><button type="button" class="pkg-usar" data-talla="${t.talla}" data-precio="${sug}" title="Usar este precio">$${sug}</button></td></tr>`;
    }).join('')}</tbody></table>
    <p class="pkg-nota">Sugerido: lo que salen sueltos con ~18% de descuento, sin bajar de 40% de ganancia${a.n > 1 && pq.esPersonalizable ? ' aunque elijan los más caros' : ''}.
      ${sinInsumos ? ' <b>Ojo:</b> no tienes capturados los insumos en Costos; el costo no los incluye.' : ''}
      ${a.dudosos.length ? `<br><i class="bi bi-exclamation-circle"></i> Costo estimado (dato raro): ${a.dudosos.map(d => `<span title="${escA(d.motivo)}">${escA(d.nombre)}</span>`).join(', ')}.` : ''}
      ${a.sinCosto.length ? `<br><i class="bi bi-question-circle"></i> Sin costo ni precio de 10 ml (se usó el promedio de los demás): ${escA(a.sinCosto.join(', '))}.` : ''}</p>`;
}

document.addEventListener('input', e => {
  if (e.target.matches('#px3, #px5, #px10, #p-max-sel')) pintarAnalisisForm();
});
document.addEventListener('change', e => {
  if (e.target.matches('#p-personalizable, #p-sorpresa')) pintarAnalisisForm();
});
document.addEventListener('click', e => {
  const b = e.target.closest('.pkg-usar');
  if (!b) return;
  document.getElementById('px' + b.dataset.talla).value = b.dataset.precio;
  pintarAnalisisForm();
});

function renderPaqueteItems() {
  pintarAnalisisForm();
  const listEl = document.getElementById('paquete-items-list');
  const emptyEl = document.getElementById('empty-items');
  
  if (paqueteItems.length === 0) {
    listEl.innerHTML = '<div style="color:var(--text-faint);text-align:center;font-size:13px;margin:10px 0;" id="empty-items">No has agregado perfumes aún.</div>';
    return;
  }
  
  listEl.innerHTML = paqueteItems.map((item, i) => `
    <div class="item-selected">
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="width:36px;height:36px;border-radius:6px;background:var(--bg-card);overflow:hidden;">
          ${item.imagen ? `<img src="${imgThumb(item.imagen)}" style="width:100%;height:100%;object-fit:cover">` : ''}
        </div>
        <div>
          <div style="font-size:14px;font-weight:600;color:var(--text-primary);">${item.nombre}</div>
          <div style="font-size:11px;color:var(--text-muted);">${item.marca}</div>
        </div>
      </div>
      <button class="item-selected-remove" onclick="removePerfumeFromPaquete(${i})"><i class="bi bi-x-circle-fill"></i></button>
    </div>
  `).join('');
}

window.save = async () => {
  const id = document.getElementById('p-id').value;
  const nombre = document.getElementById('p-nombre').value.trim();
  
  const precios = {
    '3':  +document.getElementById('px3').value  || 0,
    '5':  +document.getElementById('px5').value  || 0,
    '10': +document.getElementById('px10').value || 0
  };
  const tamanos = Object.keys(precios).filter(k => precios[k] > 0);
  
  if (!nombre || tamanos.length === 0) {
    toast('Completa el nombre y al menos un precio', 'error');
    return;
  }
  
  if (paqueteItems.length === 0) {
    toast('Agrega al menos un perfume al paquete', 'error');
    return;
  }

  const esSorpresa = document.getElementById('p-sorpresa').checked;
  const precioExtra = +document.getElementById('p-precio-extra').value || 0;
  if (esSorpresa && precioExtra > 0 && precios['3'] > 0 && precioExtra >= precios['3']) {
    toast('El precio como extra debe ser menor que el precio de 3 ml', 'error');
    return;
  }
  if (esSorpresa && precioExtra > 0 && !(precios['3'] > 0)) {
    toast('Para el precio como extra pon también el precio de 3 ml', 'error');
    return;
  }

  const btnSave = document.getElementById('btn-save');
  btnSave.disabled = true;
  btnSave.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando...';

  try {
    let imagen = '';
    if (imgMode === 'url') {
      imagen = document.getElementById('p-img-url').value.trim();
    } else {
      const file = document.getElementById('p-img-file').files[0];
      if (file) {
        toast('Subiendo imagen a Cloudinary...', 'info');
        imagen = await uploadToCloudinary(file);
      } else {
        const currentImg = document.getElementById('preview-img').src;
        imagen = currentImg.startsWith('data:') ? '' : currentImg;
      }
    }
    
    const isPers = document.getElementById('p-personalizable').checked;
    const data = {
      tipo: 'paquete',
      nombre,
      precios,
      tamanos,
      categoria: document.getElementById('p-cat').value,
      descripcion: document.getElementById('p-desc').value.trim(),
      imagen,
      items: paqueteItems,
      activo: document.getElementById('p-activo').checked,
      esPersonalizable: isPers,
      maxSeleccion: isPers ? (parseInt(document.getElementById('p-max-sel').value) || 1) : null
    };

    // De temporada: se marca, o se borra el campo al desmarcar (un paquete nuevo sin marcar ni lo lleva).
    const deTemporada = document.getElementById('p-temporada').value;
    if (deTemporada) data.temporada = deTemporada;
    else if (id) data.temporada = deleteField();

    // Sorpresa: el cliente no elige; precioExtra = 3 ml junto con otro paquete de la temporada.
    if (esSorpresa) {
      data.esSorpresa = true;
      data.esPersonalizable = false;
      data.maxSeleccion = null;
      if (precioExtra > 0) data.precioExtra = precioExtra;
      else if (id) data.precioExtra = deleteField();
    } else if (id) {
      data.esSorpresa = deleteField();
      data.precioExtra = deleteField();
    }

    if (id) {
      await updateDoc(doc(db, 'paquetes', id), data);
    } else {
      await addDoc(collection(db, 'paquetes'), { ...data, clicks: 0, creadoEn: Date.now() });
    }
    
    toast(id ? 'Paquete actualizado' : 'Paquete creado', 'success');
    closeModal();
    loadAll();
  } catch (e) {
    console.error(e);
    toast('Error: ' + e.message, 'error');
  } finally {
    btnSave.disabled  = false;
    btnSave.innerHTML = '<i class="bi bi-check2"></i> Guardar Paquete';
  }
};

window.toggleV = async (id, activo) => {
  await updateDoc(doc(db, 'paquetes', id), { activo: !activo });
  toast(activo ? 'Paquete ocultado' : 'Paquete visible', 'info');
  loadAll();
};

window.del = async (id, nombre) => {
  if (!confirm('Eliminar ' + nombre + '?')) return;
  await deleteDoc(doc(db, 'paquetes', id));
  toast('Eliminado', 'info');
  loadAll();
};

window.renderTable = renderTable;
window.loadAll = loadAll;

onAuthStateChanged(auth, user => {
  if (user) loadAll();
});
