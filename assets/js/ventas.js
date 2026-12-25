import { indiceCatalogo, guardarCatalogo, leerCatalogo, nombreLimpio, tallaTexto, PRO_EXTRA } from './canasta.js';
import { db, collection, addDoc, getDocs, doc, updateDoc, deleteDoc, writeBatch, getDoc, auth, onAuthStateChanged, serverTimestamp, increment }
  from './firebase-config.js';
import { aMs } from './alertas.js';
import { loteParaVenta } from './lotes.js?v=2';
import { paraVenderEnPanel } from './sorpresa.js';
import { renderSidebar } from '../../admin/sidebar.js?v=2';
import { toast } from './toast.js';
import { indiceClientes, idCliente, sugerirClientes, buscarCliente, sumarEncargos } from './clientes-util.js?v=4';
import { modoDeCanal, nombreTicketNuevo, resumenRenglones, totalPorTicket, validarRegistro, moverAlDia, esSellada, tieneCosto, precioAlSellar } from './registro-dia.js?v=4';
import { claveCanasta, canastaRestante } from './pos-cliente.js?v=2';
import { estadoStockAuto, siguienteEstado } from './estado-stock.js?v=3';
import { mermaGeneral, mermaPara } from './merma.js';

/**
 * Fecha local YYYY-MM-DD. toISOString() da la de UTC: en Tijuana, después de
 * las 5 de la tarde (4 en invierno) ya devolvía la fecha de mañana.
 */
const fechaLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Id con el que se agrupan las ventas de un cliente (mismo criterio que antes). */
const clienteIdPara = (nombre, fechaStr) => idCliente(nombre, fechaStr);
import '../../admin/auth-guard.js';
import { matchSearch } from './search-engine.js';
renderSidebar('ventas');
if (window.innerWidth <= 768) document.getElementById('menu-btn').style.display = 'flex';

let ventas = [], perfumes = [];
// Clientes con nombre que ya compraron (de las ventas): para sugerirlos al registrar.
let clientesConocidos = [];

// Índice ligero de clientes para que la canasta reconozca a quien ya compró.
// Se guarda en el teléfono: la canasta no tiene que leer todas las ventas.
function guardarIndiceClientes(lista) {
  try {
    const idx = indiceClientes(lista).slice(0, 400)
      .map(({ nombre, compras, ultima, ultimoPerfume }) => ({ nombre, compras, ultima, ultimoPerfume }));
    localStorage.setItem('fitoClientes', JSON.stringify(idx));
  } catch (e) { /* sin storage: la canasta funciona igual, solo sin sugerencias */ }
}

let currentPage = 1, pageSize = 10;
// "Ir al día": muestra todo lo vendido el día de una venta (YYYY-MM-DD).
let filtroDia = '';
let jorCurrentPage = 1, jorPageSize = 10, jorSearchQuery = '';
window.costoReforzada = 15; // default

// ── Cargar datos ──────────────────────────────────────────────────────────────
async function loadAll() {
  const [vs, ps, pq, confSnap, blSnap, accSnap, encSnap, tiendaSnap] = await Promise.all([
    getDocs(collection(db, 'ventas')),
    getDocs(collection(db, 'perfumes')),
    getDocs(collection(db, 'paquetes')),
    getDoc(doc(db, 'config', 'costosOperativos')).catch(() => null),
    getDoc(doc(db, 'config', 'blacklist')).catch(() => null),
    getDocs(collection(db, 'accesorios')).catch(() => []),
    // encargos de perfume completo: sus clientes también se sugieren al registrar
    getDocs(collection(db, 'ordenes_completos')).catch(() => null),
    getDoc(doc(db, 'config', 'tienda')).catch(() => null)
  ]);
  
  if (confSnap && confSnap.exists()) {
    window.costoReforzada = confSnap.data().reforzadaVenta || 15;
  }
  
  window.blacklistCache = (blSnap && blSnap.exists()) ? blSnap.data().names || [] : [];
  // La canasta avisa al ponerle nombre a un cliente, no hasta registrar.
  try { localStorage.setItem('fitoListaNegra', JSON.stringify(window.blacklistCache)); } catch (e) { /* sin storage */ }

  perfumes = []; ps.forEach(d => perfumes.push({ id: d.id, ...d.data() }));
  perfumes.sort((a,b) => a.nombre.localeCompare(b.nombre));
  
  window.paquetesData = []; 
  // Sorpresa (Calaverita) = elegir 1 del caldero al registrarla (sorpresa.js).
  pq.forEach(d => window.paquetesData.push(paraVenderEnPanel({ id: d.id, ...d.data() })));
  window.paquetesData.sort((a,b) => a.nombre.localeCompare(b.nombre));
  
  window.accesoriosData = [];
  accSnap.forEach(d => {
    let acc = { id: d.id, ...d.data() };
    if (acc.activo !== false) {
      window.accesoriosData.push(acc);
    }
  });
  window.accesoriosData.sort((a,b) => a.nombre.localeCompare(b.nombre));
  // Los precios al día para cambiar tamaño o perfume desde la canasta.
  const tienda = tiendaSnap && tiendaSnap.exists() ? tiendaSnap.data() : null;
  const antes = leerCatalogo();
  guardarCatalogo({
    lista: indiceCatalogo({ perfumes, paquetes: window.paquetesData, accesorios: window.accesoriosData }),
    proExtra: (tienda ? Number(tienda.reforzadaVenta) : antes?.proExtra) || PRO_EXTRA,
    descuento: (tienda ? tienda.descuentoCantidad : antes?.descuento) || null,
  });

  ventas = []; vs.forEach(d => {
    const data = d.data();
    ventas.push({ id: d.id, ...data, creadoEn: aMs(data.creadoEn) || data.creadoEn });
  });
  guardarIndiceClientes(ventas);
  const encargos = [];
  if (encSnap) encSnap.forEach(d => encargos.push(d.data()));
  clientesConocidos = sumarEncargos(indiceClientes(ventas), encargos);
  ventas.sort((a,b) => {
    let tA = a.creadoEn ? (typeof a.creadoEn.toMillis === 'function' ? a.creadoEn.toMillis() : a.creadoEn) : 0;
    let tB = b.creadoEn ? (typeof b.creadoEn.toMillis === 'function' ? b.creadoEn.toMillis() : b.creadoEn) : 0;
    return tB - tA;
  });

  const comboData = [
    ...window.accesoriosData.map(acc => ({ id: acc.id, nombre: '<i class="bi bi-bag-plus" style="margin-right:4px;"></i> ' + acc.nombre, marca: 'Accesorio', isAccesorio: true })),
    ...window.paquetesData.map(pq => ({ id: pq.id, nombre: '<i class="bi bi-box-seam" style="margin-right:4px;"></i> ' + pq.nombre, marca: '' })),
    ...perfumes.map(p => ({
      id: p.id,
      nombre: (p.archivado ? '<i class="bi bi-archive" style="margin-right:4px;"></i> [Archivado] ' : '') + p.nombre,
      marca: p.marca || '',
      precios: p.precios,
      lotes: p.lotes
    })),
    { id: 'custom', nombre: '<i class="bi bi-pencil" style="margin-right:4px;"></i> Escribir Manual / Otro', marca: '' }
  ];

  if (window.buildPerfumePicker) {
    window.buildPerfumePicker(
      document.getElementById('v-perfume-wrap'),
      comboData,
      (p) => {
        document.getElementById('v-perfume').value = p ? p.id : '';
        if (window.onPerfumeChange) window.onPerfumeChange();
      }
    );
  }

  renderTable();

  // El dashboard enlaza aquí con ?openDia=1; antes nadie lo leía y el botón
  // "Registro del Día" solo abría la página.
  const qs = new URLSearchParams(window.location.search);
  // Enlaces desde otras pantallas: ?canal=consignacion&q=Barbería...
  if (qs.get('canal') || qs.get('q')) {
    const fc = document.getElementById('f-canal');
    const fs = document.getElementById('search');
    if (fc && qs.get('canal')) fc.value = qs.get('canal');
    if (fs && qs.get('q')) fs.value = qs.get('q');
    renderTable();
  }
  if (qs.get('openDia') === '1' && !qs.has('openS')) {
    if (window.openDia) window.openDia();
  }
  if (qs.get('nueva') === '1' && window.openDia) window.openDia();

  // ── Interceptar Creación de Sobre Ruedas desde Canasta ──────────────────────
  if (window.location.search.includes('openS=1')) {
    if(window.openDia) window.openDia();
    const cart = JSON.parse(localStorage.getItem('posCart')||'[]');
    if(cart.length > 0) {
      document.getElementById('batch-tbody').innerHTML = '';
      batchRows = []; ticketCounter = 0;
      registroDesdeCanasta = true;
      let lastCid = -1;
      let tidActual = null;
      
      // Sort cart to group by client
      cart.sort((a,b) => (a.cartClientId || 1) - (b.cartClientId || 1));
      
      let infoClientes = {};
      try { infoClientes = JSON.parse(localStorage.getItem('posClientInfo') || '{}') || {}; } catch (e) { /* sin datos de cobro */ }

      cart.forEach((item) => {
        let isPaquete = false;
        if (window.paquetesData && window.paquetesData.find(x => x.id === item.id)) {
           isPaquete = true;
        }
        let finalTalla = String(item.ml);
        if (isPaquete && !finalTalla.startsWith('Paquete')) finalTalla = 'Paquete ' + finalTalla;

        let hhmm = '';
        if (item.addedAt) {
           const d = new Date(item.addedAt);
           hhmm = ' a las ' + d.toLocaleTimeString('es-MX', {hour: '2-digit', minute:'2-digit'});
        }
        
        const deLista = item.precioLista != null ? ` (normal $${item.precioLista})` : '';
        let notaBase = `Venta: ${item.paqueteItems ? nombreLimpio(item) : item.nombre} ${/^\d+$/.test(item.ml) ? `de ${item.ml}ml` : `(${tallaTexto(item.ml).toLowerCase()})`} a $${item.precio}${deLista}${hhmm}`;

        const cid = item.cartClientId || 1;
        const names = JSON.parse(localStorage.getItem('posClientNames')||'{}');
        const clientName = names[cid] || `Cliente ${cid}`;
        
        // Cómo pagó y si quedó a deber, puesto en "Cobrar" de la canasta.
        const cobro = infoClientes[cid] || {};
        const estadoCobro = cobro.estado === 'pendiente' ? 'pendiente' : 'pagada';
        if (cid !== lastCid) {
          tidActual = crearTicket(clientName, { metodo: cobro.metodo || 'efectivo' });
          lastCid = cid;
        }
        
        let isReforzada = false;
        let basePrecio = 0;
        const itemsList = tallaItems(item.id);
        const found = itemsList.find(i => i.value === finalTalla);
        if (found && found.precio) {
          basePrecio = found.precio;
          if (+item.precio > found.precio) {
            isReforzada = true;
          }
        }
        // La canasta ya lo dice; adivinarlo por el precio fallaba si lo cambiabas a mano.
        if (typeof item.reforzada === 'boolean') isReforzada = item.reforzada;
        
        const rid = ++batchRowCounter;
        const row = { 
          rid, perfumeId: item.id, talla: finalTalla, 
          cantidad: item.cant || 1, precio: item.precio, 
          cliente: clientName, tid: tidActual, metodoPago: cobro.metodo || 'efectivo', estado: estadoCobro, notas: notaBase,
          perfumeNombre: item.nombre || '', perfumeMarca: item.marca || '',
          canastaKey: claveCanasta(item),
          costoCompleto: item.costoCompleto,
          creadoEnOffset: item.cartClientId || 0,
          reforzada: isReforzada,
          basePrecio: basePrecio
        };
        if (item.paqueteItems) {
           row.paqueteItemsStorefront = item.paqueteItems;
           row.notas = notaBase + ' ↳ [' + item.paqueteItems.map(i => i.nombre).join(', ') + ']';
        }
        batchRows.push(row);
        const tr = buildBatchRowEl(row);
        document.getElementById('batch-tbody').appendChild(tr);

        // Forzar UI para que coincida con el row precargado (ahora seguro porque hay perfumes)
        setTimeout(() => {
          const inpPerf = tr.querySelector('td:nth-child(1) input');
          if(inpPerf) inpPerf.value = `${item.nombre} · ${item.marca||''}`;
          
          const tallaWrap = tr.querySelector('td:nth-child(2) div');
          if(tallaWrap && tallaWrap._setItems) {
            tallaWrap._setItems(tallaItems(item.id));
            tallaWrap._setValue(finalTalla); // esto disparará onChange y batchRefreshTotal
            
            // Restore checkbox state visually
            const refChk = tr.querySelector('td:nth-child(2) input[type="checkbox"]');
            if (refChk && row.reforzada) {
              refChk.checked = true;
              // Re-assign row.reforzada since _setValue might have reset it
              const r = batchRows.find(x => x.rid === rid);
              if (r) {
                r.reforzada = true;
                r.basePrecio = row.basePrecio;
              }
            }
          }
          
          const estadoWrap = tr.querySelector('.td-estado div');
          if(estadoWrap && estadoWrap._setValue) {
            estadoWrap._setValue(estadoCobro);
            row.estado = estadoCobro;
          }
          
          // Re-aplicar el precio y total porque onChange de _setValue podría haber sobreescrito el precio
          // Si era un precio personalizado o manual desde el carrito
          batchSet(rid, 'precio', item.precio);
          const inPrecio = tr.querySelector('.td-precio input');
          if(inPrecio) inPrecio.value = item.precio;
          batchRefreshTotal(rid);
          
        }, 50);
      });
      updateBatchResumen();
      window.sincronizarModoDia();  // ya con los renglones: tickets y nombre prellenado
    }
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

// ── Filtros ───────────────────────────────────────────────────────────────────
function getFiltered() {
  const q  = document.getElementById('search').value.toLowerCase();
  const fe = document.getElementById('f-estado').value;
  const fp = document.getElementById('f-periodo').value;
  const fc = document.getElementById('f-canal').value;
  const fpe = document.getElementById('f-perfume-estado')?.value;

  const now = Date.now();
  
  // Set de IDs activos y archivados para filtro rápido
  const activeIds = new Set(perfumes.filter(p => !p.archivado).map(p => p.id));
  const archivedIds = new Set(perfumes.filter(p => p.archivado).map(p => p.id));
  const pkgIds = new Set(window.paquetesData.map(p => p.id));

  return ventas.filter(v => {
    if (filtroDia && fechaLocal(new Date(aMs(v.creadoEn) || 0)) !== filtroDia) return false;
    if (fe && v.estado !== fe) return false;
    if (fc && v.canal !== fc) return false;
    if (fp) {
      const desde = fp === 'hoy' ? new Date().setHours(0,0,0,0) : now - (+fp)*86400000;
      if ((v.creadoEn||0) < desde) return false;
    }
    if (q) {
      if (!matchSearch(q, (v.cliente||'') + ' ' + (v.perfumeNombre||'') + ' ' + (v.perfumeMarca||''))) return false;
    }
    
    if (fpe) {
      // Para ventas de paquetes, iteramos sobre sus items. Si es venta normal, checamos su id.
      let isPkg = pkgIds.has(v.perfumeId) || (v.paqueteItems && v.paqueteItems.length > 0);
      let isActive = activeIds.has(v.perfumeId) || isPkg;
      let isArchived = archivedIds.has(v.perfumeId);
      let isDeleted = !isActive && !isArchived && !isPkg;
      
      if (fpe === 'activo' && !isActive) return false;
      if (fpe === 'archivado' && !isArchived) return false;
      if (fpe === 'eliminado' && !isDeleted) return false;
    }
    return true;
  });
}

// Reset page when filters change
(function patchFilters() {
  const searchEl = document.getElementById('search');
  const estadoEl = document.getElementById('f-estado');
  const canalEl  = document.getElementById('f-canal');
  const fpeEl    = document.getElementById('f-perfume-estado');
  if (searchEl) searchEl.addEventListener('input', () => { currentPage = 1; });
  if (estadoEl) estadoEl.addEventListener('change', () => { currentPage = 1; });
  if (canalEl)  canalEl.addEventListener('change', () => { currentPage = 1; });
  if (fpeEl)    fpeEl.addEventListener('change', () => { currentPage = 1; });
})();

function updateKPIs(fil) {
  const activas = fil.filter(v => v.estado !== 'cancelada');
  document.getElementById('k-total').textContent = '$' + activas.reduce((s,v)=>s+(+v.precio||0)*(+v.cantidad||1),0).toLocaleString('es-MX',{minimumFractionDigits:0});
  document.getElementById('k-cant').textContent = activas.reduce((s,v)=>s+(+v.cantidad||1),0);
  document.getElementById('k-pagadas').textContent = fil.filter(v=>v.estado==='pagada').length;
  document.getElementById('k-pend').textContent = fil.filter(v=>v.estado==='pendiente').length;
}

window.onLoteChange = () => {
  const pId = document.getElementById('v-perfume').value;
  const isPaquete = !!(window.paquetesData && window.paquetesData.find(x => x.id === pId));
  const lId = document.getElementById('v-lote')?.value || 'lote-1';
  if (pId && pId !== 'custom') {
    window.updateTallaOptions(pId, lId, isPaquete);
  }
};

window.getLoteRemaining = (perfId, loteId) => {
  if (!perfumes || !ventas) return { cap: 100, sold: 0, rem: 100, hasResto: false };
  const p = perfumes.find(x => x.id === perfId);
  if (!p || !p.lotes) return { cap: parseFloat(p?.tamanoBotella)||100, sold: 0, rem: parseFloat(p?.tamanoBotella)||100, hasResto: false };
  const l = p.lotes.find(x => x.id === loteId);
  if (!l) return { cap: parseFloat(p.tamanoBotella)||100, sold: 0, rem: parseFloat(p.tamanoBotella)||100, hasResto: false };
  
  let totalMl = 0;
  let hasResto = false;
  ventas.forEach(v => {
    if (v.estado === 'cancelada') return; // ignore canceled!
    if (v.perfumeId === perfId && v.loteId === loteId) {
       if (v.talla === 'Resto') {
         hasResto = true;
       } else if (v.talla !== 'Completo') {
         const ml = parseInt(v.talla);
         if (!isNaN(ml)) {
           totalMl += ml * (+v.cantidad || 1);
         }
       }
    } else if (v.paqueteItems) {
       const sub = v.paqueteItems.find(i => i.id === perfId);
       if (sub && sub.loteId === loteId) {
          let ml = 0;
          if (v.talla && v.talla.startsWith('Paquete ')) ml = parseInt(v.talla.replace('Paquete ',''));
          else ml = parseInt(v.talla || '0');
          if (!isNaN(ml)) totalMl += ml * (+v.cantidad||1);
       }
    }
  });
  
  const cap = parseFloat(l.tamano) || 100;
  if (hasResto) totalMl = cap;
  
  return { cap, sold: totalMl, rem: Math.max(0, cap - totalMl), hasResto };
};

// La botella marcada como activa manda (lotes.js → loteParaVenta). Antes ganaba
// siempre la más nueva por fecha, aunque el dueño hubiera marcado otra.
window.getSmartLoteId = (p, saleDate) => loteParaVenta(p, saleDate);

window.updateTallaOptions = (perfId, loteId, isPaquete) => {
  const tallaSel = document.getElementById('v-talla');
  let p = perfumes.find(x => x.id === perfId);
  let isAccesorio = false;
  if (!p && window.paquetesData) {
    p = window.paquetesData.find(x => x.id === perfId);
    // isPaquete should already be true if it was selected from picker
  }
  if (!p && window.accesoriosData) {
    p = window.accesoriosData.find(x => x.id === perfId);
    if (p) isAccesorio = true;
  }
  if (!p) return;
  
  if (isAccesorio) {
    tallaSel.innerHTML = `<option value="1 ud" data-precio="${p.precio}">1 ud — $${p.precio}</option>`;
    if (window.onTallaChange) window.onTallaChange();
    return;
  }

  const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
  let availableMl = 999;
  let hasResto = false;
  
  if (!isPaquete) {
    const st = window.getLoteRemaining(perfId, loteId);
    availableMl = st.rem;
    hasResto = st.hasResto;
  }

  const opts = Object.entries(pr).filter(([k,v]) => {
     if (+v <= 0) return false;
     // Filter decant sizes if bottle doesn't have enough ml!
     const sizeMl = parseInt(k);
     if (!isPaquete && !isNaN(sizeMl) && sizeMl > availableMl) return false;
     return true;
  }).map(([k,v]) => `<option value="${isPaquete ? 'Paquete ' : ''}${k}" data-precio="${v}">${isPaquete ? 'Paquete ' : ''}${k} ml — $${v}</option>`);
  
  if (!isPaquete) {
    // Only show Resto if not already sold, and there is SOME remaining capacity
    if (!hasResto && availableMl > 0) {
      opts.push(`<option value="Resto" data-precio="">Resto de Botella (Usada) 🍾</option>`);
    }
    opts.push(`<option value="Completo" data-precio="">Botella Sellada 🍾</option>`);
  }

  const currentVal = tallaSel.value;
  tallaSel.innerHTML = '<option value="">Selecciona talla</option>' + opts.join('');
  
  if (currentVal) {
    const exists = Array.from(tallaSel.options).some(o => o.value === currentVal);
    if (exists) tallaSel.value = currentVal;
  }

  if (window.onTallaChange) window.onTallaChange();
};

window.onPerfumeChange = () => {
  const id = document.getElementById('v-perfume').value;
  const customInp = document.getElementById('v-perfume-custom');
  const tallaSel = document.getElementById('v-talla');
  const precioEl = document.getElementById('v-precio');
  const customItemsCont = document.getElementById('v-custom-items-container');
  
  if (customItemsCont) {
    customItemsCont.style.display = 'none';
    customItemsCont.innerHTML = '';
  }
  
  if (id === 'custom') {
    if (customInp) customInp.style.display = 'block';
    tallaSel.innerHTML = '<option value="Completo">Botella Completa</option><option value="Otro">Otro (Manual)</option>';
    precioEl.value = '';
    const loteGrp = document.getElementById('v-lote-group');
    if (loteGrp) {
      loteGrp.style.display = 'none';
      document.getElementById('v-lote').innerHTML = '';
    }
    camposSellada(tallaSel.value);
    return;
  }
  if (customInp) { customInp.style.display = 'none'; customInp.value = ''; }

  let p = perfumes.find(x => x.id === id);
  let isPaquete = false;
  if (!p && window.paquetesData) {
    p = window.paquetesData.find(x => x.id === id);
    if (p) isPaquete = true;
  }
  
  if (!p) { tallaSel.innerHTML = '<option value="">Selecciona talla</option>'; return; }
  
  if (isPaquete && p.esPersonalizable && customItemsCont) {
    customItemsCont.style.display = 'block';
    customItemsCont.innerHTML = `<label style="font-size:12px; font-weight:bold; color:var(--gold);">Elige ${p.maxSeleccion || 3} perfumes:</label>
      <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
        ${(p.items||[]).map(i => `
          <label style="display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer;">
            <input type="checkbox" class="v-custom-chk" value="${i.nombre}" data-max="${p.maxSeleccion||3}" onchange="checkVentasCustomLimit(this)">
            ${i.nombre} (${i.marca||''})
          </label>
        `).join('')}
      </div>
    `;
  }
  
  const loteGroup = document.getElementById('v-lote-group');
  const loteSel = document.getElementById('v-lote');
  let actLoteId = 'lote-1';
  if (loteGroup && loteSel) {
    if (p.lotes && p.lotes.length > 0) {
      loteSel.innerHTML = p.lotes.map((l, i) => `<option value="${l.id}">Botella #${i+1} (${new Date(l.fecha).toLocaleDateString('es-MX')})</option>`).join('');
      loteSel.value = window.getSmartLoteId(p, Date.now());
      actLoteId = loteSel.value;
      loteGroup.style.display = 'block';
    } else {
      loteGroup.style.display = 'none';
      loteSel.innerHTML = '';
    }
  }

  window.updateTallaOptions(id, actLoteId, isPaquete);
};

/**
 * Botella sellada: pide lo que costó y no muestra botella asignada (no sale de
 * la abierta). Antes el lote salía igual y el costo se quedaba de la venta anterior.
 */
function camposSellada(talla) {
  const sellada = esSellada(talla);
  const costoGrp = document.getElementById('v-costo-group');
  const costoEl = document.getElementById('v-costo');
  if (costoGrp) costoGrp.style.display = sellada ? 'block' : 'none';
  if (costoEl && !sellada) costoEl.value = '';
  document.getElementById('v-precio').placeholder = sellada ? '¿En cuánto la vendiste?' : '0.00';
  const loteGrp = document.getElementById('v-lote-group');
  const loteSel = document.getElementById('v-lote');
  if (loteGrp && loteSel) {
    const pid = document.getElementById('v-perfume').value;
    const esPaq = !!(window.paquetesData && window.paquetesData.some(x => x.id === pid));
    loteGrp.style.display = !sellada && !esPaq && loteSel.options.length ? 'block' : 'none';
  }
}

window.onTallaChange = () => {
  const tallaSel = document.getElementById('v-talla');
  const precioEl = document.getElementById('v-precio');
  const refWrap = document.getElementById('v-reforzada-wrap');
  const refChk = document.getElementById('v-reforzada');
  const refLbl = document.getElementById('v-reforzada-lbl');
  
  const opt = tallaSel.selectedOptions[0];
  let basePrecio = 0;
  
  const val = tallaSel.value;
  camposSellada(val);

  if (opt?.dataset.precio) {
    basePrecio = parseFloat(opt.dataset.precio) || 0;
    precioEl.value = basePrecio || '';
  } else if (esSellada(val)) {
    const catalogo = [...tallaSel.options].map(o => o.dataset.precio);
    precioEl.value = precioAlSellar(precioEl.value, catalogo, window.costoReforzada);
  }
  
  // Solo aplica para 5ml y 10ml, y no para paquetes
  if (val === '5' || val === '10') {
    refWrap.style.display = 'flex';
    refLbl.textContent = '+$' + window.costoReforzada;
  } else {
    refWrap.style.display = 'none';
    refChk.checked = false;
  }
  
  window.onReforzadaChange();
};

window.onReforzadaChange = () => {
  const tallaSel = document.getElementById('v-talla');
  const precioEl = document.getElementById('v-precio');
  const refChk = document.getElementById('v-reforzada');
  
  const opt = tallaSel.selectedOptions[0];
  if (!opt || !opt.dataset.precio) return;
  
  let basePrecio = parseFloat(opt.dataset.precio) || 0;
  if (refChk && refChk.checked) {
    basePrecio += (window.costoReforzada || 15);
  }
  precioEl.value = basePrecio;
};

window.checkVentasCustomLimit = (chk) => {
  const max = parseInt(chk.dataset.max) || 3;
  const checked = document.querySelectorAll('.v-custom-chk:checked');
  if (checked.length > max) {
    chk.checked = false;
    toast(`Solo puedes elegir ${max}`, 'warning');
  }
};

window.irAlDia = (id) => {
  const v = ventas.find(x => x.id === id);
  if (!v || !aMs(v.creadoEn)) return;
  filtroDia = fechaLocal(new Date(aMs(v.creadoEn)));
  // Se ve el día completo: sin búsqueda ni otros filtros que escondan ventas.
  ['search', 'f-estado', 'f-canal', 'f-periodo', 'f-perfume-estado'].forEach(fid => {
    const el = document.getElementById(fid);
    if (el) el.value = '';
  });
  currentPage = 1;
  window.renderTable();
  document.getElementById('chip-dia')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

window.quitarFiltroDia = () => {
  filtroDia = '';
  currentPage = 1;
  window.renderTable();
};

function pintarChipDia(fil) {
  const el = document.getElementById('chip-dia');
  if (!el) return;
  if (!filtroDia) { el.innerHTML = ''; return; }
  const [y, m, d] = filtroDia.split('-').map(Number);
  const nombreDia = new Date(y, m - 1, d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const total = fil.reduce((s, v) => s + (+v.precio || 0) * (+v.cantidad || 1), 0);
  const lugares = [...new Set(fil.map(v => v.lugar).filter(Boolean))];
  el.innerHTML = `<div class="chip-dia">
    <div><i class="bi bi-calendar-day"></i> <strong>Todo lo del ${nombreDia}</strong>
      <span>${fil.length} venta${fil.length === 1 ? '' : 's'} · ${total.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}${lugares.length ? ' · ' + lugares.join(', ') : ''}</span></div>
    <button class="btn btn-sm btn-outline" onclick="quitarFiltroDia()"><i class="bi bi-x-lg"></i> Ver todas</button>
  </div>`;
}

window.renderTable = () => {
  const fil = getFiltered();
  pintarChipDia(fil);
  updateKPIs(fil);
  document.getElementById('count-label').textContent = fil.length + ' ventas';
  const tb = document.getElementById('tbody');

  // Pagination calc
  const totalPages = Math.max(1, Math.ceil(fil.length / pageSize));
  if (currentPage > totalPages) currentPage = totalPages;
  const start = (currentPage - 1) * pageSize;
  const end = Math.min(start + pageSize, fil.length);
  const pageItems = fil.slice(start, end);

  if (!fil.length) {
    tb.innerHTML = '<tr><td colspan="8"><div class="empty-state"><i class="bi bi-receipt"></i><h3>Sin ventas</h3><p>Registra tu primera venta.</p></div></td></tr>';
    renderPagination(0, 0, 0, 1);
    if(window.renderJornadas) window.renderJornadas(fil);
    return;
  }
  const canalLabel = { mercado: 'Sobre ruedas', online: 'Online/WA', otro: 'Otro', consignacion: 'Punto externo' };
  const canalClass = { mercado: 'mercado', online: 'online', otro: 'otro', consignacion: 'consignacion' };
  tb.innerHTML = pageItems.map(v => {
    let fechaDate = v.creadoEn;
    if (fechaDate && typeof fechaDate.toDate === 'function') fechaDate = fechaDate.toDate();
    else if (fechaDate) fechaDate = new Date(fechaDate);
    const fecha = fechaDate ? fechaDate.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'}) : '—';
    const total = ((+v.precio||0)*(+v.cantidad||1)).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
    const canal = v.canal || 'online';
    const metodo = v.metodoPago || 'efectivo';
    const metodoMap = { efectivo: '💵 Efectivo', transferencia: '🏦 Transfer.', tarjeta: '💳 Tarjeta', otro: 'Otro' };
    let bundleInfo = '';
    let bundleBtn = '';
    let cleanName = v.perfumeNombre || '—';
    if (v.paqueteItems && v.paqueteItems.length > 0) {
      cleanName = cleanName.split(' [')[0];
      const divPrice = ((+v.precio || 0) / v.paqueteItems.length).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
      let tStr = v.talla || '';
      const m = tStr.match(/\d+/);
      if (m) tStr = `${m[0]} ml`;
      
      const itemsHtml = v.paqueteItems.map(i => `
        <div style="display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid rgba(255,255,255,0.05);">
          <span style="color:var(--text-primary); font-size:12px; flex:2;">↳ ${i.nombre}</span>
          <span style="color:var(--text-muted); font-size:12px; flex:1; text-align:center;">${tStr}</span>
          <span style="color:var(--text-primary); font-size:12px; flex:1; text-align:right;">${divPrice}</span>
        </div>
      `).join('');
      
      bundleInfo = `<div id="sub-${v.id}" style="display:none; margin-top:8px; padding:8px 12px; background:var(--bg-card2); border-radius:6px; border:1px solid rgba(255,255,255,0.05);">${itemsHtml}</div>`;
      bundleBtn = `<button class="btn-icon" onclick="const e = document.getElementById('sub-${v.id}'); e.style.display = e.style.display === 'none' ? 'block' : 'none';" title="Ver contenido" style="margin-left:8px; background:rgba(201,168,76,0.1); color:var(--gold); width:24px; height:24px; border-radius:50%; font-size:10px;"><i class="bi bi-chevron-down"></i></button>`;
    }
    return `<tr>
      <td style="color:var(--text-muted);font-size:13px">${fecha}</td>
      <td>
        <div style="display:flex; align-items:center;"><strong>${cleanName}</strong>${bundleBtn}</div>
        ${bundleInfo}
      </td>
      <td><span class="badge-ml">${tallaTexto(v.talla)} × ${v.cantidad||1}</span></td>
      <td><strong>${total}</strong></td>
      <td>${v.cliente||'<span style="color:var(--text-faint)">—</span>'}</td>
      <td><span class="badge-canal ${canalClass[canal]}">${canalLabel[canal]||canal}</span></td>
      <td style="font-size:12px; color:var(--text-muted); white-space:nowrap;">${metodoMap[metodo]||metodo}</td>
      <td><span class="badge-estado ${v.estado||'pendiente'}">${v.estado||'pendiente'}</span></td>
      <td><div style="display:flex;gap:6px">
        ${filtroDia ? '' : `<button class="btn-icon" onclick="irAlDia('${v.id}')" title="Ver todo lo vendido ese día"><i class="bi bi-calendar-day"></i></button>`}
        <button class="btn-icon" onclick="editVenta('${v.id}')" title="Editar venta"><i class="bi bi-pencil-square"></i></button>
        <button class="btn-icon" onclick="del('${v.id}')" title="Eliminar"><i class="bi bi-trash" style="color:var(--danger)"></i></button>
      </div></td>
    </tr>`;
  }).join('');

  renderPagination(fil.length, start + 1, end, totalPages);
  if(window.renderJornadas) window.renderJornadas(fil);
};

// ── Jornadas Sobre Ruedas rendering ──────────────────────────────────────────
window.renderJornadas = (fil) => {
  if (!fil) {
    const q = document.getElementById('search') ? document.getElementById('search').value.trim() : '';
    fil = typeof getFilteredData === 'function' ? getFilteredData(q) : ventas;
  }
  const container = document.getElementById('jornadas-sr');
  const list = document.getElementById('jornadas-list');
  if (!container || !list) return;

  const mercadoVentas = fil.filter(v => v.canal === 'mercado');
  if (!mercadoVentas.length) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'block';

  // Agrupar por día (usando inicio del día local del creadoEn)
  const grupos = {};
  mercadoVentas.forEach(v => {
    let dVal = v.creadoEn || 0;
    if (dVal && typeof dVal.toDate === 'function') dVal = dVal.toDate();
    const d = new Date(dVal);
    const dateKey = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if (!grupos[dateKey]) grupos[dateKey] = { ventas: [], lugar: '', nota: '', ts: v.creadoEn };
    grupos[dateKey].ventas.push(v);
    if (v.lugar) grupos[dateKey].lugar = v.lugar;
    if (v.notas) {
      const parts = v.notas.split(' | ');
      if (parts.length > 1) grupos[dateKey].nota = parts[parts.length - 1];
      else if (!v.notas.startsWith('Cliente compró') && !v.notas.startsWith('Venta:')) {
        if (!grupos[dateKey].nota) grupos[dateKey].nota = v.notas;
      }
    }
  });

  let arrGrupos = Object.entries(grupos).sort((a, b) => {
    let tA = a[1].ts ? (typeof a[1].ts.toMillis === 'function' ? a[1].ts.toMillis() : a[1].ts) : 0;
    let tB = b[1].ts ? (typeof b[1].ts.toMillis === 'function' ? b[1].ts.toMillis() : b[1].ts) : 0;
    return tB - tA;
  });
  
  if (jorSearchQuery) {
    const q = jorSearchQuery.toLowerCase();
    arrGrupos = arrGrupos.filter(([dateKey, grp]) => {
      const dateObj = new Date(dateKey + 'T12:00:00');
      const dateStr = dateObj.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }).toLowerCase();
      if (dateStr.includes(q)) return true;
      if (grp.lugar && grp.lugar.toLowerCase().includes(q)) return true;
      if (grp.nota && grp.nota.toLowerCase().includes(q)) return true;
      return false;
    });
  }
  
  const totalItems = arrGrupos.length;
  const totalPages = Math.ceil(totalItems / jorPageSize) || 1;
  if (jorCurrentPage > totalPages) jorCurrentPage = totalPages;
  if (jorCurrentPage < 1) jorCurrentPage = 1;
  
  const startIndex = (jorCurrentPage - 1) * jorPageSize;
  const endIndex = Math.min(startIndex + jorPageSize, totalItems);
  const pageItems = arrGrupos.slice(startIndex, endIndex);

  list.innerHTML = pageItems.map(([dateKey, grp], idx) => {
      const dateObj = new Date(dateKey + 'T12:00:00');
      const dateStr = dateObj.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
      const totalVendido = grp.ventas.reduce((s,v) => s + (+v.precio||0)*(+v.cantidad||1), 0);
      
      const tbodyHtml = grp.ventas.map(v => {
        const total = ((+v.precio||0)*(+v.cantidad||1)).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
        const metodo = v.metodoPago || 'efectivo';
        const metodoMap = { efectivo: '💵 Efect.', transferencia: '🏦 Transf.', tarjeta: '💳 Tarjeta', otro: 'Otro' };
        let bundleInfo = '';
        let bundleBtn = '';
        let cleanName = v.perfumeNombre || '—';
        if (v.paqueteItems && v.paqueteItems.length > 0) {
          cleanName = cleanName.split(' [')[0];
          const divPrice = ((+v.precio || 0) / v.paqueteItems.length).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
          let tStr = v.talla || '';
          const m = tStr.match(/\d+/);
          if (m) tStr = `${m[0]} ml`;
          
          const itemsHtml = v.paqueteItems.map(i => `
            <div style="display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid rgba(255,255,255,0.05);">
              <span style="color:var(--text-primary); font-size:12px; flex:2;">↳ ${i.nombre}</span>
              <span style="color:var(--text-muted); font-size:12px; flex:1; text-align:center;">${tStr}</span>
              <span style="color:var(--text-primary); font-size:12px; flex:1; text-align:right;">${divPrice}</span>
            </div>
          `).join('');
          
          bundleInfo = `<div id="sub-jor-${v.id}" style="display:none; margin-top:8px; padding:8px 12px; background:var(--bg-card2); border-radius:6px; border:1px solid rgba(255,255,255,0.05);">${itemsHtml}</div>`;
          bundleBtn = `<button class="btn-icon" onclick="event.stopPropagation(); const e = document.getElementById('sub-jor-${v.id}'); e.style.display = e.style.display === 'none' ? 'block' : 'none';" title="Ver contenido" style="margin-left:8px; background:rgba(201,168,76,0.1); color:var(--gold); width:24px; height:24px; border-radius:50%; font-size:10px;"><i class="bi bi-chevron-down"></i></button>`;
        }
        return `<tr>
          <td>
            <div style="display:flex; align-items:center;"><strong>${cleanName}</strong>${bundleBtn}</div>
            ${bundleInfo}
          </td>
          <td><span class="badge-ml">${tallaTexto(v.talla)} × ${v.cantidad||1}</span></td>
          <td><strong>${total}</strong></td>
          <td>${v.cliente||'<span style="color:var(--text-faint)">—</span>'}</td>
          <td style="font-size:12px; color:var(--text-muted);">${metodoMap[metodo]||metodo}</td>
          <td><span class="badge-estado ${v.estado||'pendiente'}">${v.estado||'pendiente'}</span></td>
          <td><div style="display:flex;gap:6px">
            <button class="btn-icon" onclick="editVenta('${v.id}')" title="Editar venta"><i class="bi bi-pencil-square"></i></button>
            <button class="btn-icon" onclick="del('${v.id}')" title="Eliminar"><i class="bi bi-trash" style="color:var(--danger)"></i></button>
          </div></td>
        </tr>`;
      }).join('');

      return `
        <div class="jornada-card">
          <div class="jornada-header" onclick="this.parentElement.classList.toggle('open')">
            <div class="jornada-header-left">
              <div class="jornada-date">${dateStr}</div>
              ${grp.lugar ? `<div class="jornada-lugar"><i class="bi bi-geo-alt-fill"></i> ${grp.lugar}</div>` : ''}
            </div>
            <div class="jornada-header-right">
              <div class="jornada-stats">
                <span>${grp.ventas.length} ventas</span>
                <strong>$${totalVendido.toLocaleString('es-MX', {minimumFractionDigits:0})}</strong>
              </div>
              <button class="btn-icon" style="margin-left:15px; font-size:16px; color:var(--primary);" onclick="event.stopPropagation(); window.editarGrupoDia('${dateKey}')" title="Editar Jornada Completa"><i class="bi bi-pencil-square"></i></button>
              <i class="bi bi-chevron-down jornada-toggle" style="margin-left:5px;"></i>
            </div>
          </div>
          <div class="jornada-body">
            <div class="jornada-body-inner">
              ${grp.nota ? `<div class="jornada-notas"><i class="bi bi-info-circle"></i> <span>${grp.nota}</span></div>` : ''}
              <div class="jornada-table-wrap">
                <table>
                  <thead><tr><th>Perfume</th><th>Talla</th><th>Precio</th><th>Cliente</th><th>Método</th><th>Estado</th><th>Acciones</th></tr></thead>
                  <tbody>${tbodyHtml}</tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
    
  renderJorPagination(totalItems, totalItems === 0 ? 0 : startIndex + 1, endIndex, totalPages);
};

// ── Jornadas Pagination ──────────────────────────────────────────────────────
function renderJorPagination(total, from, to, totalPages) {
  const infoEl = document.getElementById('jor-pagination-info');
  if (total === 0) {
    infoEl.textContent = '0 jornadas';
  } else {
    infoEl.textContent = `${from}–${to} de ${total}`;
  }
  const wrap = document.getElementById('jor-pagination-controls');
  if (totalPages <= 1) { wrap.innerHTML = ''; return; }
  let html = '';
  html += `<button class="page-btn" onclick="goToJorPage(${jorCurrentPage - 1})" ${jorCurrentPage === 1 ? 'disabled' : ''} title="Anterior"><i class="bi bi-chevron-left"></i></button>`;
  const pages = buildPageNumbers(jorCurrentPage, totalPages);
  pages.forEach(p => {
    if (p === '...') {
      html += `<button class="page-btn page-ellipsis" disabled>…</button>`;
    } else {
      html += `<button class="page-btn${p === jorCurrentPage ? ' active' : ''}" onclick="goToJorPage(${p})">${p}</button>`;
    }
  });
  html += `<button class="page-btn" onclick="goToJorPage(${jorCurrentPage + 1})" ${jorCurrentPage === totalPages ? 'disabled' : ''} title="Siguiente"><i class="bi bi-chevron-right"></i></button>`;
  wrap.innerHTML = html;
}

window.onJorSearch = () => {
  jorSearchQuery = document.getElementById('jor-search').value.trim();
  jorCurrentPage = 1;
  renderJornadas();
};

window.onJorPageSizeChange = () => {
  jorPageSize = parseInt(document.getElementById('jor-page-size').value) || 10;
  jorCurrentPage = 1;
  renderJornadas();
};

window.goToJorPage = (p) => {
  jorCurrentPage = p;
  renderJornadas();
  document.getElementById('jornadas-sr').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// ── Pagination rendering ─────────────────────────────────────────────────────
function renderPagination(total, from, to, totalPages) {
  const infoEl = document.getElementById('pagination-info');
  if (total === 0) {
    infoEl.textContent = '0 ventas';
  } else {
    infoEl.textContent = `${from}–${to} de ${total}`;
  }
  const wrap = document.getElementById('pagination-controls');
  if (totalPages <= 1) { wrap.innerHTML = ''; return; }
  let html = '';
  html += `<button class="page-btn" onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''} title="Anterior"><i class="bi bi-chevron-left"></i></button>`;
  const pages = buildPageNumbers(currentPage, totalPages);
  pages.forEach(p => {
    if (p === '...') {
      html += `<button class="page-btn page-ellipsis" disabled>…</button>`;
    } else {
      html += `<button class="page-btn${p === currentPage ? ' active' : ''}" onclick="goToPage(${p})">${p}</button>`;
    }
  });
  html += `<button class="page-btn" onclick="goToPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''} title="Siguiente"><i class="bi bi-chevron-right"></i></button>`;
  wrap.innerHTML = html;
}

function buildPageNumbers(current, total) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  const pages = [1];
  if (current > 3) pages.push('...');
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
  if (current < total - 2) pages.push('...');
  pages.push(total);
  return pages;
}

window.goToPage = (page) => {
  currentPage = page;
  renderTable();
  document.querySelector('.card .table-wrap')?.scrollIntoView({behavior:'smooth', block:'nearest'});
};

window.onPageSizeChange = () => {
  pageSize = +document.getElementById('page-size').value || 10;
  currentPage = 1;
  renderTable();
};

// ── Export CSV ────────────────────────────────────────────────────────────────
window.exportCSV = () => {
  const fil = getFiltered();
  if (!fil.length) { toast('No hay ventas para exportar', 'error'); return; }
  const headers = ['Fecha','Perfume','Marca','Talla (ml)','Cantidad','Precio Unit.','Total','Cliente','Canal','Estado','Notas'];
  const rows = fil.map(v => {
    let dValExport = v.creadoEn;
    if (dValExport && typeof dValExport.toDate === 'function') dValExport = dValExport.toDate();
    else if (dValExport) dValExport = new Date(dValExport);
    const fecha = dValExport ? dValExport.toLocaleDateString('es-MX') : '';
    const total = (+v.precio||0)*(+v.cantidad||1);
    return [
      fecha, v.perfumeNombre||'', v.perfumeMarca||'', v.talla||'',
      v.cantidad||1, v.precio||0, total,
      v.cliente||'', v.canal||'', v.estado||'', v.notas||''
    ].map(c => `"${String(c).replace(/"/g,'""')}"` ).join(',');
  });
  const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ventas_${document.getElementById('f-periodo').value||'total'}_${fechaLocal()}.csv`;
  a.click();
  toast('CSV exportado', 'success');
};

// ── Modal individual ──────────────────────────────────────────────────────────
window.openModal = () => {
  ['v-id','v-cliente','v-notas'].forEach(id => {
    if(document.getElementById(id)) document.getElementById(id).value = '';
  });
  document.getElementById('v-precio').value = '';
  document.getElementById('v-cantidad').value = 1;
  document.getElementById('v-estado').value = 'pagada';
  document.getElementById('v-canal').value = 'online';
  document.getElementById('v-perfume').value = '';
  const pWrap = document.getElementById('v-perfume-wrap');
  if (pWrap && pWrap._perfReset) pWrap._perfReset();
  document.getElementById('v-talla').innerHTML = '<option value="">Selecciona talla</option>';
  document.getElementById('v-lote').innerHTML = '';
  camposSellada('');
  const customItemsCont = document.getElementById('v-custom-items-container');
  if (customItemsCont) {
    customItemsCont.style.display = 'none';
    customItemsCont.innerHTML = '';
  }
  document.getElementById('modal-title').textContent = 'Nueva Venta';
  document.getElementById('btn-save').innerHTML = '<i class="bi bi-check2"></i> Guardar Venta';
  document.getElementById('modal').classList.add('open');
  document.body.classList.add('modal-open');
};
window.closeModal = () => {
  document.getElementById('modal').classList.remove('open');
  document.body.classList.remove('modal-open');
};

// ── Editar venta existente (CRUD) ─────────────────────────────────────────────
window.editVenta = (id) => {
  const v = ventas.find(x => x.id === id);
  if (!v) { toast('Venta no encontrada', 'error'); return; }
  document.getElementById('v-id').value = v.id;
  document.getElementById('v-cliente').value = v.cliente || '';
  document.getElementById('v-notas').value = v.notas || '';
  document.getElementById('v-precio').value = v.precio || '';
  document.getElementById('v-cantidad').value = v.cantidad || 1;
  document.getElementById('v-estado').value = v.estado || 'pagada';
  document.getElementById('v-canal').value = v.canal || 'online';
  document.getElementById('v-metodopago').value = v.metodoPago || 'efectivo';
  const refChk = document.getElementById('v-reforzada');
  if (refChk) refChk.checked = v.reforzada || false;
  const perfSel = document.getElementById('v-perfume');
  const customInp = document.getElementById('v-perfume-custom');
  
  if (!v.perfumeId && v.perfumeNombre) {
    perfSel.value = 'custom';
    const pWrap = document.getElementById('v-perfume-wrap');
    if (pWrap && pWrap._perfSetId) pWrap._perfSetId('custom');
    if (customInp) {
      customInp.style.display = 'block';
      customInp.value = v.perfumeNombre;
    }
  } else {
    perfSel.value = v.perfumeId || '';
    const pWrap = document.getElementById('v-perfume-wrap');
    if (pWrap && pWrap._perfSetId) pWrap._perfSetId(v.perfumeId || '');
    if (customInp) { customInp.style.display = 'none'; customInp.value = ''; }
  }

  let p = perfumes.find(x => x.id === v.perfumeId);
  let isPaquete = false;
  if (!p && window.paquetesData) {
    p = window.paquetesData.find(x => x.id === v.perfumeId);
    if (p) isPaquete = true;
  }
  
  const tallaSel = document.getElementById('v-talla');
  const precioEl = document.getElementById('v-precio');
  const customItemsCont = document.getElementById('v-custom-items-container');
  if (customItemsCont) customItemsCont.style.display = 'none';
  
  if (p) {
    if (isPaquete && p.esPersonalizable && customItemsCont) {
      customItemsCont.style.display = 'block';
      const prevIds = (v.paqueteItems || []).map(i => i.id);
      customItemsCont.innerHTML = `<label style="font-size:12px; font-weight:bold; color:var(--gold);">Elige ${p.maxSeleccion || 3} perfumes:</label>
        <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
          ${(p.items||[]).map(i => {
            const isChecked = prevIds.includes(i.id) ? 'checked' : '';
            let pxStr = '';
            let targetMl = '5';
            if (v.talla) {
              const m = v.talla.match(/\d+/);
              if (m) targetMl = m[0];
            }
            let fullPerf = perfumes.find(x => x.id === i.id);
            if (!fullPerf) fullPerf = perfumes.find(x => x.nombre === i.nombre);
            if (fullPerf && fullPerf.precios && fullPerf.precios[targetMl]) {
              pxStr = ` <span style="color:var(--text-faint); font-weight:normal; margin-left:auto; font-size:13px;">$${fullPerf.precios[targetMl]}</span>`;
            }
            return `
            <label style="display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer;">
              <input type="checkbox" class="v-custom-chk" value="${i.nombre}" data-id="${i.id}" data-max="${p.maxSeleccion||3}" onchange="checkVentasCustomLimit(this)" ${isChecked}>
              <span style="flex:1;">${i.nombre} (${i.marca||''})</span>
              ${pxStr}
            </label>
          `}).join('')}
        </div>
      `;
    }

    const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
    const opts = Object.entries(pr).filter(([,val])=>+val>0)
      .map(([k,val]) => `<option value="${isPaquete ? 'Paquete ' : ''}${k}" data-precio="${val}">${isPaquete ? 'Paquete ' : ''}${k} ml — $${val}</option>`);
    if (!isPaquete) {
      opts.push(`<option value="Resto" data-precio="">Resto de Botella (Usada)</option>`);
      opts.push(`<option value="Completo" data-precio="">Botella Sellada</option>`);
    }
    tallaSel.innerHTML = '<option value="">Selecciona talla</option>' + opts.join('');
    // Al cambiar de talla corre onTallaChange (el onchange del HTML). Aquí se
    // reemplazaba por uno que solo ponía el precio, y desde la primera edición ya
    // no se mostraba ni limpiaba el costo de la botella sellada.

    const loteGroup = document.getElementById('v-lote-group');
    const loteSel = document.getElementById('v-lote');
    if (loteGroup && loteSel && !isPaquete) {
      if (p.lotes && p.lotes.length > 0) {
        loteSel.innerHTML = p.lotes.map((l, i) => `<option value="${l.id}">Botella #${i+1} (${new Date(l.fecha).toLocaleDateString('es-MX')})</option>`).join('');
        loteSel.value = v.loteId || window.getSmartLoteId(p, v.creadoEn ? (v.creadoEn.toMillis ? v.creadoEn.toMillis() : v.creadoEn) : null);
        loteGroup.style.display = 'block';
      } else {
        loteGroup.style.display = 'none';
        loteSel.innerHTML = '';
      }
    } else if (loteGroup && isPaquete) {
      loteGroup.style.display = 'none';
    }
  } else if (perfSel.value === 'custom') {
    tallaSel.innerHTML = '<option value="Completo">Botella Completa</option><option value="Otro">Otro (Manual)</option>';
    const loteGroup = document.getElementById('v-lote-group');
    if (loteGroup) {
      loteGroup.style.display = 'none';
      document.getElementById('v-lote').innerHTML = '';
    }
  } else {
    tallaSel.innerHTML = '<option value="">Selecciona talla</option>';
  }
  
  tallaSel.value = v.talla || '';
  // El costo es el de ESTA venta: antes el campo se quedaba con el de la anterior
  // y al guardar se le pegaba a esta.
  document.getElementById('v-costo').value = v.costoCompleto ?? '';
  camposSellada(tallaSel.value);
  // Cargar el perfume dispara el precio automático de la talla con el catálogo
  // de hoy: se restaura lo que se cobró y si llevaba botella reforzada.
  precioEl.value = v.precio ?? '';
  const refChkEdit = document.getElementById('v-reforzada');
  if (refChkEdit) refChkEdit.checked = !!v.reforzada;
  
  const refWrap = document.getElementById('v-reforzada-wrap');
  if (refWrap) {
    if (v.talla === '5' || v.talla === '10') {
      refWrap.style.display = 'flex';
      const refLbl = document.getElementById('v-reforzada-lbl');
      if (refLbl) refLbl.textContent = '+$' + (window.costoReforzada || 15);
    } else {
      refWrap.style.display = 'none';
    }
  }

  document.getElementById('modal-title').textContent = 'Editar Venta';
  document.getElementById('btn-save').innerHTML = '<i class="bi bi-check2"></i> Actualizar Venta';
  document.getElementById('modal').classList.add('open');
  document.body.classList.add('modal-open');
};

window.save = async () => {
  const editId    = document.getElementById('v-id').value;
  const perfumeId = document.getElementById('v-perfume').value;
  const talla     = document.getElementById('v-talla').value;
  const precio    = +document.getElementById('v-precio').value;
  const cantidad  = +document.getElementById('v-cantidad').value || 1;
  const estado    = document.getElementById('v-estado').value;
  const canal     = document.getElementById('v-canal').value;
  const metodoPago = document.getElementById('v-metodopago').value;
  const clienteName = document.getElementById('v-cliente').value.trim();
  const costoStr = document.getElementById('v-costo')?.value;
  const costo = esSellada(talla) && tieneCosto(costoStr) ? +costoStr : null;

  if (!perfumeId || !talla || !precio) { toast('Completa perfume, talla y precio (*)', 'error'); return; }
  if (esSellada(talla) && costo === null) {
    toast('Pon cuánto te costó la botella', 'error');
    document.getElementById('v-costo')?.focus();
    return;
  }
  
  if (clienteName && window.blacklistCache && window.blacklistCache.map(n => n.toLowerCase()).includes(clienteName.toLowerCase())) {
    Swal.fire({
      icon: 'error',
      title: 'Cliente Bloqueado <i class="bi bi-slash-circle"></i>',
      text: `El cliente "${clienteName}" se encuentra en la Lista Negra. No puedes registrarle nuevas ventas.`
    });
    return;
  }
  
  let perfumeNombre = '';
  let perfumeMarca = '';
  let paqueteItemsToSave = null;
  
  if (perfumeId === 'custom') {
    perfumeNombre = document.getElementById('v-perfume-custom')?.value.trim() || 'Perfume Manual';
  } else {
    let p = perfumes.find(x => x.id === perfumeId);
    let isPaquete = false;
    if (!p && window.paquetesData) {
      p = window.paquetesData.find(x => x.id === perfumeId);
      if (p) isPaquete = true;
    }
    
    perfumeNombre = p?.nombre || '';
    perfumeMarca = isPaquete ? 'Combos Fitoscents' : (p?.marca || '');
    
    if (isPaquete) {
      if (p?.esPersonalizable) {
        const checked = Array.from(document.querySelectorAll('.v-custom-chk:checked'));
        if (checked.length < (p.maxSeleccion || 3)) {
          toast(`Selecciona ${p.maxSeleccion || 3} perfumes para el paquete`, 'warning');
          return;
        }
        perfumeNombre += ` [${checked.map(c => c.value).join(', ')}]`;
        paqueteItemsToSave = checked.map(c => {
          const cid = c.dataset.id && c.dataset.id !== "undefined" ? c.dataset.id : null;
          let subPerf = cid ? perfumes.find(x => x.id === cid) : null;
          if (!subPerf) subPerf = perfumes.find(x => x.nombre === c.value); // Fallback por nombre para paquetes viejos
          
          return {
            id: subPerf ? subPerf.id : (cid || ''),
            nombre: c.value || '',
            loteId: window.getSmartLoteId(subPerf, Date.now())
          };
        });
      } else {
        paqueteItemsToSave = (p?.items || []).map(i => {
          const iid = i.id && i.id !== "undefined" ? i.id : null;
          let subPerf = iid ? perfumes.find(x => x.id === iid) : null;
          if (!subPerf) subPerf = perfumes.find(x => x.nombre === i.nombre);
          
          return {
            id: subPerf ? subPerf.id : (iid || ''),
            nombre: i.nombre || '',
            loteId: window.getSmartLoteId(subPerf, Date.now())
          };
        });
      }
    }
  }

  const btn = document.getElementById('btn-save');
  btn.disabled = true; btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando...';
  
  const data = {
    perfumeId: (perfumeId === 'custom') ? '' : perfumeId,
    perfumeNombre, perfumeMarca,
    talla, precio, cantidad, estado, canal, metodoPago,
    cliente: document.getElementById('v-cliente').value.trim(),
    notas:   document.getElementById('v-notas').value.trim(),
    reforzada: document.getElementById('v-reforzada')?.checked || false,
    basePrecio: (document.getElementById('v-reforzada')?.checked || false)
                ? parseFloat(document.getElementById('v-precio').value) - (window.costoReforzada || 15)
                : parseFloat(document.getElementById('v-precio').value)
  };
  
  if (costo !== null) {
    data.costoCompleto = costo;
  }

  if (paqueteItemsToSave) {
    data.paqueteItems = paqueteItemsToSave;
  }

  // La sellada no sale de ninguna botella abierta: no se le asigna lote.
  if (perfumeId !== 'custom' && !esSellada(talla)) {
    let p = perfumes.find(x => x.id === perfumeId);
    if (!p && window.paquetesData) p = window.paquetesData.find(x => x.id === perfumeId);
    
    let loteVal = document.getElementById('v-lote')?.value;
    if (loteVal && !paqueteItemsToSave) {
      data.loteId = loteVal;
    } else if (p && p.loteActivo && !paqueteItemsToSave) {
      data.loteId = p.loteActivo;
    } else if (!paqueteItemsToSave) {
      data.loteId = 'lote-1'; // Default fallback
    }
  }
  try {
    if (editId) {
      // Si cambió el nombre, el id de cliente también (si no, quedaba agrupado
      // con el nombre viejo: un "Cliente 3" renombrado seguía contando como de paso).
      const original = ventas.find(x => x.id === editId);
      if (original && (original.cliente || '') !== (data.cliente || '')) {
        data.clienteId = clienteIdPara(data.cliente, fechaLocal(new Date(aMs(original.creadoEn) || Date.now())));
      }
      await updateDoc(doc(db, 'ventas', editId), data);
      toast('Venta actualizada', 'success');
    } else {
      data.creadoEn = serverTimestamp();
      await addDoc(collection(db, 'ventas'), data);
      toast('Venta registrada', 'success');
    }
    
    // Check overflow (solo ventas nuevas: editar no vuelve a descontar inventario)
    if (editId) {
      // nada
    } else if (data.paqueteItems) {
      data.paqueteItems.forEach(sub => {
         let ml = parseInt((data.talla||'').replace('Paquete ','')) || parseInt(data.talla) || 0;
         if(ml > 0 && window.checkLoteOverflow) window.checkLoteOverflow(sub.id, sub.loteId, ml * (+data.cantidad||1));
      });
    } else if (data.perfumeId) {
      let isAccesorio = window.accesoriosData && window.accesoriosData.find(x => x.id === data.perfumeId);
      if (isAccesorio) {
        try {
          const newStock = Math.max(0, (isAccesorio.stock || 0) - (+data.cantidad || 1));
          await updateDoc(doc(db, 'accesorios', data.perfumeId), { stock: newStock });
          isAccesorio.stock = newStock;
        } catch(e) { console.error('Error actualizando stock accesorio', e); }
      } else {
        if (['2','3','5','10','30'].includes(data.talla)) {
          if (window.checkLoteOverflow) window.checkLoteOverflow(data.perfumeId, data.loteId, parseInt(data.talla) * (+data.cantidad||1));
        }
      }
    }
    // Agotado / por acabarse según lo que quede en la botella (también al editar).
    const idsVenta = data.paqueteItems ? data.paqueteItems.map(s => s.id) : [data.perfumeId];
    revisarStock(idsVenta, [{ ...data, id: editId || undefined, creadoEn: Date.now() }]);
    
    closeModal();
    loadAll();
  } catch(e) { toast('Error: ' + e.message, 'error'); }
  finally {
    btn.disabled = false;
    btn.innerHTML = editId
      ? '<i class="bi bi-check2"></i> Actualizar Venta'
      : '<i class="bi bi-check2"></i> Guardar Venta';
  }
};

window.editEstado = (id, estado) => {
  document.getElementById('es-id').value = id;
  document.getElementById('es-valor').value = estado;
  document.getElementById('modal-estado').classList.add('open');
  document.body.classList.add('modal-open');
};
window.closeEstado = () => {
  document.getElementById('modal-estado').classList.remove('open');
  document.body.classList.remove('modal-open');
};
window.guardarEstado = async () => {
  const id     = document.getElementById('es-id').value;
  const estado = document.getElementById('es-valor').value;
  await updateDoc(doc(db,'ventas',id), { estado });
  toast('Estado actualizado', 'info');
  closeEstado();
  loadAll();
};

window.del = async (id) => {
  const result = await Swal.fire({
    title: '¿Estás seguro?',
    text: "Eliminarás esta venta permanentemente",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    cancelButtonColor: '#4f98a3',
    confirmButtonText: 'Sí, eliminar',
    cancelButtonText: 'Cancelar'
  });
  
  if (result.isConfirmed) {
    await deleteDoc(doc(db,'ventas',id));
    toast('Venta eliminada', 'info');
    loadAll();
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// CUSTOM DROPDOWN (sin <select> nativo) — reutilizable para Talla y Estado
// buildCustomDropdown(container, items, defaultLabel, onChange)
// items: [{ value, label, dot }]  dot: color CSS (opcional)
// ─────────────────────────────────────────────────────────────────────────────
function buildCustomDropdown(container, items, defaultLabel, onChange) {
  container.style.cssText = 'position:relative;width:100%;';

  // Botón visible
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.style.cssText = [
    'width:100%', 'padding:5px 28px 5px 8px', 'border:1px solid var(--border)',
    'border-radius:6px', 'font-size:13px', 'background:var(--surface)', 'color:var(--text-muted)',
    'text-align:left', 'cursor:pointer', 'position:relative', 'white-space:nowrap',
    'overflow:hidden', 'text-overflow:ellipsis', 'display:flex', 'align-items:center', 'gap:6px'
  ].join(';');
  btn.innerHTML = `<span class="cdd-label" style="flex:1;overflow:hidden;text-overflow:ellipsis">${defaultLabel}</span><i class="bi bi-chevron-down" style="position:absolute;right:7px;top:50%;transform:translateY(-50%);font-size:11px;color:var(--text-muted)"></i>`;
  container.appendChild(btn);

  // Dropdown portal montado en body
  const dd = document.createElement('div');
  dd.style.cssText = [
    'position:fixed', 'z-index:99999',
    'background:var(--bg-card,#1c1b19)',
    'border:1px solid var(--border,rgba(255,255,255,.15))',
    'border-radius:8px',
    'box-shadow:0 8px 32px rgba(0,0,0,.8)',
    'padding:4px 0',
    'display:none',
    'min-width:130px',
    'overflow-y:auto'
  ].join(';');
  document.body.appendChild(dd);

  let selectedValue = null;
  let isOpen = false;
  let abiertoEn = 0;

  function reposition() {
    const r = btn.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const spaceAbove = r.top;
    
    if (spaceBelow < 260 && spaceAbove > spaceBelow) {
      dd.style.top = 'auto';
      dd.style.bottom = (window.innerHeight - r.top + 3) + 'px';
      dd.style.maxHeight = Math.min(260, spaceAbove - 10) + 'px';
    } else {
      dd.style.bottom = 'auto';
      dd.style.top = (r.bottom + 3) + 'px';
      dd.style.maxHeight = Math.min(260, spaceBelow - 10) + 'px';
    }
    
    dd.style.left  = r.left + 'px';
    dd.style.width = Math.max(r.width, 130) + 'px';
  }

  function renderItems() {
    dd.innerHTML = '';
    const dedo = window.matchMedia('(max-width: 700px)').matches; // opciones grandes en el teléfono
    items.forEach(item => {
      const opt = document.createElement('div');
      opt.style.cssText = [
        dedo ? 'padding:13px 14px' : 'padding:8px 12px', 'cursor:pointer', dedo ? 'font-size:15px' : 'font-size:13px',
        'color:var(--text-primary)', 'display:flex', 'align-items:center', 'gap:8px',
        'transition:background .1s'
      ].join(';');
      if (item.dot) {
        const dot = document.createElement('span');
        dot.style.cssText = `width:8px;height:8px;border-radius:50%;background:${item.dot};flex-shrink:0;`;
        opt.appendChild(dot);
      }
      const lbl = document.createElement('span');
      lbl.textContent = item.label;
      opt.appendChild(lbl);
      if (item.value === selectedValue) {
        opt.style.background = 'var(--bg-card2,rgba(201,168,76,.15))';
        opt.style.color = 'var(--accent)';
      }
      opt.addEventListener('mouseover', () => { opt.style.background = 'var(--bg-card2,rgba(201,168,76,.15))'; opt.style.color = 'var(--accent)'; });
      opt.addEventListener('mouseout',  () => { opt.style.background = item.value === selectedValue ? 'var(--bg-card2,rgba(201,168,76,.15))' : ''; opt.style.color = item.value === selectedValue ? 'var(--accent)' : 'var(--text-primary)'; });
      opt.addEventListener('mousedown', e => {
        e.preventDefault();
        choose(item);
      });
      dd.appendChild(opt);
    });
  }

  function choose(item) {
    selectedValue = item.value;
    const labelEl = btn.querySelector('.cdd-label');
    if (item.dot) {
      labelEl.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.dot};margin-right:6px;"></span>${item.label}`;
    } else {
      labelEl.textContent = item.label;
    }
    btn.style.color = 'var(--text-primary)';
    closeDD();
    onChange(item.value);
  }

  function openDD() {
    reposition();
    renderItems();
    dd.style.display = 'block';
    isOpen = true;
    abiertoEn = Date.now();
    btn.querySelector('i').className = 'bi bi-chevron-up';
    btn.querySelector('i').style.cssText = 'position:absolute;right:7px;top:50%;transform:translateY(-50%);font-size:11px;color:var(--text-muted)';
  }

  function closeDD() {
    dd.style.display = 'none';
    isOpen = false;
    const ico = btn.querySelector('i');
    if (ico) { ico.className = 'bi bi-chevron-down'; }
  }

  btn.addEventListener('click', e => {
    e.stopPropagation();
    isOpen ? closeDD() : openDD();
  });

  const outsideClick = e => {
    if (!container.contains(e.target) && !dd.contains(e.target)) closeDD();
  };
  document.addEventListener('mousedown', outsideClick);

  // En el teléfono, tocar la talla cierra el teclado y la pantalla cambia de
  // tamaño: antes eso cerraba el menú recién abierto y había que tocar dos
  // veces. Ahora el cambio de tamaño solo lo reacomoda, y un desplazamiento
  // justo al abrir (el del teclado) tampoco lo cierra.
  const closeOnScroll = (e) => {
    if (e.target === dd || (e.target instanceof Node && dd.contains(e.target))) return;
    if (dd.style.display === 'none') return;
    if (e.type === 'resize' || Date.now() - abiertoEn < 700) { reposition(); return; }
    closeDD();
  };
  window.addEventListener('scroll', closeOnScroll, true);
  window.addEventListener('resize', closeOnScroll, true);
  window.addEventListener('touchmove', closeOnScroll, { capture: true, passive: true });
  window.addEventListener('wheel', closeOnScroll, { capture: true, passive: true });

  // API pública
  container._getValue  = () => selectedValue;
  container._open      = () => { if (!isOpen) openDD(); };
  container._setValue  = (v) => {
    const item = items.find(i => i.value === v);
    if (item) choose(item);
  };
  container._setItems  = (newItems) => {
    items.length = 0;
    newItems.forEach(i => items.push(i));
    selectedValue = null;
    const labelEl = btn.querySelector('.cdd-label');
    labelEl.textContent = defaultLabel;
    btn.style.color = 'var(--text-muted)';
  };
  container._destroy = () => {
    dd.remove();
    document.removeEventListener('mousedown', outsideClick);
    window.removeEventListener('scroll', closeOnScroll, true);
    window.removeEventListener('resize', closeOnScroll, true);
    window.removeEventListener('touchmove', closeOnScroll, true);
    window.removeEventListener('wheel', closeOnScroll, true);
  };

  return container;
}

// ── Combobox perfume con portal ───────────────────────────────────────────────
function buildCombobox(container, onSelect) {
  container.style.cssText = 'position:relative;width:100%;';

  const inp = document.createElement('input');
  inp.type = 'text';
  inp.placeholder = '— Perfume —';
  inp.autocomplete = 'off';
  inp.style.cssText = 'width:100%;min-width:160px;';
  container.appendChild(inp);

  const dd = document.createElement('ul');
  dd.style.cssText = [
    'position:fixed', 'z-index:9999',
    'background:var(--card-bg,#1c1b19)',
    'border:1px solid var(--border,rgba(255,255,255,.12))',
    'border-radius:8px',
    'box-shadow:0 8px 32px rgba(0,0,0,.55)',
    'max-height:260px', 'overflow-y:auto',
    'padding:4px 0', 'margin:0', 'list-style:none',
    'display:none', 'min-width:220px',
  ].join(';');
  document.body.appendChild(dd);

  let activeIdx = -1;

  function reposition() {
    const r = inp.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const spaceAbove = r.top;
    
    if (spaceBelow < 260 && spaceAbove > spaceBelow) {
      dd.style.top = 'auto';
      dd.style.bottom = (window.innerHeight - r.top + 4) + 'px';
      dd.style.maxHeight = Math.min(260, spaceAbove - 10) + 'px';
    } else {
      dd.style.bottom = 'auto';
      dd.style.top = (r.bottom + 4) + 'px';
      dd.style.maxHeight = Math.min(260, spaceBelow - 10) + 'px';
    }
    
    dd.style.left = r.left + 'px';
    dd.style.width = Math.max(r.width, 220) + 'px';
  }

  function renderItems(q) {
    const allOpts = [...perfumes];
    if (window.paquetesData) {
      window.paquetesData.forEach(p => allOpts.push({ ...p, isPaquete: true }));
    }
    const list = q
      ? allOpts.filter(p => matchSearch(q, p.nombre + ' ' + (p.marca||'')))
      : allOpts;
    dd.innerHTML = '';
    activeIdx = -1;
    if (!list.length) {
      const li = document.createElement('li');
      li.textContent = 'Sin resultados';
      li.style.cssText = 'padding:10px 14px;color:var(--text-muted,#888);font-size:13px;';
      dd.appendChild(li);
      return;
    }
    list.forEach((p, i) => {
      const li = document.createElement('li');
      li.style.cssText = (window.matchMedia('(max-width: 700px)').matches ? 'padding:12px 14px;' : 'padding:8px 14px;') + 'cursor:pointer;border-bottom:1px solid rgba(255,255,255,.05);';
      const pName = p.isPaquete ? `<i class="bi bi-box-seam"></i> ${p.nombre}` : p.nombre;
      li.innerHTML = `<span style="color:var(--text,#e0e0e0);font-size:14px;font-weight:500;">${pName}</span><br>
        <span style="color:var(--text-muted,#888);font-size:12px;">${p.marca||''}</span>`;
      li.addEventListener('mousedown', e => { e.preventDefault(); choose(p); });
      li.addEventListener('mouseover', () => setActive(i, list));
      dd.appendChild(li);
    });
  }

  function setActive(i, list) {
    const items = dd.querySelectorAll('li');
    items.forEach((el, idx) => {
      // Resaltado con el dorado de la marca; antes caía a un azul de respaldo
      // porque --primary no existía.
      el.style.background = idx === i ? 'var(--accent-soft)' : '';
      const spans = el.querySelectorAll('span');
      if (spans.length) {
        spans[0].style.color = idx === i ? 'var(--accent)' : 'var(--text-primary)';
        spans[1].style.color = 'var(--text-muted)';
      }
    });
    activeIdx = i;
  }

  function choose(p) {
    const pName = p && p.isPaquete ? `[Paquete] ${p.nombre}` : (p ? p.nombre : '');
    inp.value = p ? `${pName} ${p.marca ? '· ' + p.marca : ''}` : '';
    closeDD();
    inp.blur();
    onSelect(p);
  }

  function openDD() { reposition(); dd.style.display = 'block'; renderItems(inp.value); }
  function closeDD() { dd.style.display = 'none'; }

  inp.addEventListener('focus', openDD);
  inp.addEventListener('input', () => { openDD(); renderItems(inp.value); });
  inp.addEventListener('blur', () => {
    setTimeout(() => {
      // Si escribieron algo pero no seleccionaron, auto-seleccionar
      const q = inp.value.trim();
      if (q && q.indexOf('·') === -1) {
        const allOpts = [...perfumes];
        if (window.paquetesData) {
          window.paquetesData.forEach(p => allOpts.push({ ...p, isPaquete: true }));
        }
        const exact = allOpts.find(p => p.nombre.toLowerCase() === q.toLowerCase());
        if (exact) {
          choose(exact);
        } else {
          choose({ id: 'custom', nombre: q, marca: '(Manual)' });
        }
      } else if (!q) {
        onSelect(null);
      }
      closeDD();
    }, 200);
  });
  inp.addEventListener('keydown', e => {
    const items = dd.querySelectorAll('li');
    const q = inp.value;
    const allOpts = [...perfumes];
    if (window.paquetesData) {
      window.paquetesData.forEach(p => allOpts.push({ ...p, isPaquete: true }));
    }
    const list = q ? allOpts.filter(p => matchSearch(q, p.nombre+' '+(p.marca||''))) : allOpts;
    if (e.key === 'ArrowDown') { e.preventDefault(); const n=Math.min(activeIdx+1,items.length-1); setActive(n,list); items[n]?.scrollIntoView({block:'nearest'}); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); const n=Math.max(activeIdx-1,0); setActive(n,list); items[n]?.scrollIntoView({block:'nearest'}); }
    else if (e.key === 'Enter') { 
      e.preventDefault(); 
      if (activeIdx>=0&&list[activeIdx]) choose(list[activeIdx]); 
      else if (q.trim()) choose({ id: 'custom', nombre: q.trim(), marca: '(Manual)' });
    }
    else if (e.key === 'Escape') closeDD();
  });

  const closeOnScroll = (e) => { 
    if (e.target === dd || (e.target instanceof Node && dd.contains(e.target))) return;
    if (dd.style.display !== 'none') closeDD(); 
  };
  window.addEventListener('scroll', closeOnScroll, true);
  window.addEventListener('resize', closeOnScroll, true);
  window.addEventListener('touchmove', closeOnScroll, { capture: true, passive: true });
  window.addEventListener('wheel', closeOnScroll, { capture: true, passive: true });
  
  container._destroyCombobox = () => {
    dd.remove();
    window.removeEventListener('scroll', closeOnScroll, true);
    window.removeEventListener('resize', closeOnScroll, true);
    window.removeEventListener('touchmove', closeOnScroll, true);
    window.removeEventListener('wheel', closeOnScroll, true);
  };
  return { inp };
}

// ── Opciones de estado ────────────────────────────────────────────────────────
const ESTADO_ITEMS = [
  { value: 'pagada',    label: 'Pagada',    dot: '#22c55e' },
  { value: 'pendiente', label: 'Pendiente', dot: '#f59e0b' },
  { value: 'cancelada', label: 'Cancelada', dot: '#ef4444' },
];

function tallaItems(perfumeId) {
  if (perfumeId === 'custom') {
    return [
      { value: 'Completo', label: 'Botella Completa', precio: '' },
      { value: 'Otro', label: 'Otro (Manual)', precio: '' }
    ];
  }
  if (!perfumeId) return [];
  let p = perfumes.find(x => x.id === perfumeId);
  let isPaquete = false;
  let isAccesorio = false;
  if (!p && window.paquetesData) {
    p = window.paquetesData.find(x => x.id === perfumeId);
    if (p) isPaquete = true;
  }
  if (!p && window.accesoriosData) {
    p = window.accesoriosData.find(x => x.id === perfumeId);
    if (p) isAccesorio = true;
  }
  if (!p) return [];
  
  if (isAccesorio) {
    if (p.precios && Object.values(p.precios).some(v => +v > 0)) {
      return Object.entries(p.precios).filter(([,v])=>+v>0)
        .map(([k,v]) => ({ value: k, label: `${k}ml — $${v}`, precio: +v }));
    }
    const pr = p.precio || 0;
    return [{ value: '1 ud', label: `1 ud — $${pr}`, precio: pr }];
  }
  
  const items = Object.entries(p.precios||{}).filter(([,v])=>+v>0)
    .map(([k,v]) => ({ value: isPaquete ? `Paquete ${k}` : k, label: `${isPaquete ? 'Paquete ' : ''}${k}ml — $${v}`, precio: +v }));
  if (!isPaquete) {
    items.push({ value: 'Resto', label: 'Resto de Botella (Usada) 🍾', precio: '' });
    items.push({ value: 'Completo', label: 'Botella Sellada 🍾', precio: '' });
  }
  return items;
}

function buildBatchRowEl(row) {
  const { rid, cantidad, precio, cliente, estado, notas } = row;

  const tr = document.createElement('tr');
  tr.dataset.rid = rid;

  // ── Celda Perfume: combobox portal ────────────────────────────────────────
  const tdPerf = document.createElement('td');
  tdPerf.className = 'td-perfume';
  tdPerf.style.minWidth = '180px';
  const perfWrap = document.createElement('div');
  tdPerf.appendChild(perfWrap);
  tr.appendChild(tdPerf);

  // ── Celda Talla: custom dropdown portal ───────────────────────────────────
  const tdTalla = document.createElement('td');
  tdTalla.className = 'td-talla';
  tdTalla.dataset.label = 'Talla';
  tdTalla.style.minWidth = '120px';
  const tallaWrap = document.createElement('div');
  tdTalla.appendChild(tallaWrap);
  tr.appendChild(tdTalla);
  buildCustomDropdown(tallaWrap, [], '— Talla —', (val) => {
    const r = batchRows.find(x => x.rid === rid);
    if (!r) return;
    r.talla = val;
    // auto-fill precio
    const items = tallaItems(r.perfumeId);
    const found = items.find(i => i.value === val);
    let base = 0;
    if (found?.precio) {
      base = found.precio;
      r.basePrecio = base; // guardar precio base
      r.precio = base + (r.reforzada ? window.costoReforzada : 0);
      inPrecio.value = r.precio;
    }

    const sellada = esSellada(val);
    if (sellada) {
      r.precio = precioAlSellar(r.precio, items.map(i => i.precio), window.costoReforzada);
      inPrecio.value = r.precio ?? '';
    } else {
      r.costoCompleto = null;
      inCosto.value = '';
    }
    inCosto.style.display = sellada ? 'block' : 'none';

    // Toggle reforzada visibility
    if (val === '5' || val === '10') {
      refWrap.style.display = 'flex';
    } else {
      refWrap.style.display = 'none';
      if (refChk.checked) {
        refChk.checked = false;
        r.reforzada = false;
        if (r.basePrecio) {
          r.precio = r.basePrecio;
          inPrecio.value = r.precio;
        }
      }
    }
    batchRefreshTotal(rid);
    updateBatchResumen();
  });
  
  const refWrap = document.createElement('label');
  refWrap.style.display = 'none';
  refWrap.style.alignItems = 'center';
  refWrap.style.gap = '4px';
  refWrap.style.marginTop = '4px';
  refWrap.style.fontSize = '11px';
  refWrap.style.color = 'var(--text-muted)';
  refWrap.style.cursor = 'pointer';
  
  const refChk = document.createElement('input');
  refChk.type = 'checkbox';
  refChk.style.accentColor = 'var(--accent)';
  refChk.onchange = () => {
    const r = batchRows.find(x => x.rid === rid);
    if (!r) return;
    r.reforzada = refChk.checked;
    if (r.basePrecio) {
      r.precio = r.basePrecio + (r.reforzada ? window.costoReforzada : 0);
      inPrecio.value = r.precio;
      batchRefreshTotal(rid);
      updateBatchResumen();
    }
  };
  
  refWrap.appendChild(refChk);
  const refLbl = document.createElement('span');
  refLbl.textContent = 'Reforzada';
  refWrap.appendChild(refLbl);
  tdTalla.appendChild(refWrap);

  // Botella sellada: lo que costó, para que la ganancia salga bien.
  const inCosto = document.createElement('input');
  inCosto.type = 'number'; inCosto.min = '0'; inCosto.id = `brow-costo-${rid}`;
  inCosto.className = 'brow-costo';
  inCosto.placeholder = '¿Cuánto te costó? $';
  inCosto.style.display = 'none';
  inCosto.value = row.costoCompleto ?? '';
  inCosto.oninput = () => { batchSet(rid, 'costoCompleto', inCosto.value); inCosto.classList.remove('falta'); };
  tdTalla.appendChild(inCosto);

  // ── Celda Cantidad ────────────────────────────────────────────────────────
  const tdCant = document.createElement('td');
  tdCant.className = 'td-cant';
  tdCant.dataset.label = 'Cant.';
  const inCant = document.createElement('input');
  inCant.type = 'number'; inCant.min = '1'; inCant.value = cantidad || 1;
  inCant.oninput = () => { batchSet(rid,'cantidad',inCant.value); batchRefreshTotal(rid); };
  tdCant.appendChild(inCant);
  tr.appendChild(tdCant);

  // ── Celda Precio ──────────────────────────────────────────────────────────
  const tdPrecio = document.createElement('td');
  tdPrecio.className = 'td-precio';
  tdPrecio.dataset.label = 'Precio';
  const inPrecio = document.createElement('input');
  inPrecio.type = 'number'; inPrecio.min = '0'; inPrecio.id = `brow-precio-${rid}`;
  inPrecio.value = precio || ''; inPrecio.placeholder = '$';
  inPrecio.oninput = () => { batchSet(rid,'precio',inPrecio.value); batchRefreshTotal(rid); };
  tdPrecio.appendChild(inPrecio);
  tr.appendChild(tdPrecio);

  // ── Celda Total ───────────────────────────────────────────────────────────
  const tdTotal = document.createElement('td');
  tdTotal.className = 'td-total'; tdTotal.id = `brow-total-${rid}`;
  tdTotal.dataset.label = 'Total';
  tdTotal.textContent = '—';
  tr.appendChild(tdTotal);

  // ── Celda Cliente ─────────────────────────────────────────────────────────

  // ── Celda Estado: custom dropdown portal ──────────────────────────────────
  const tdEstado = document.createElement('td');
  tdEstado.className = 'td-estado';
  tdEstado.dataset.label = 'Estado';
  const estadoWrap = document.createElement('div');
  tdEstado.appendChild(estadoWrap);
  tr.appendChild(tdEstado);
  buildCustomDropdown(estadoWrap, [...ESTADO_ITEMS], 'Estado', (val) => {
    batchSet(rid,'estado',val);
  });
  // Valor por defecto: pagada
  estadoWrap._setValue('pagada');

  // ── Celda Nota ────────────────────────────────────────────────────────────
  const tdNota = document.createElement('td');
  tdNota.className = 'td-notas';
  tdNota.dataset.label = 'Nota';
  const inNota = document.createElement('input');
  inNota.type = 'text'; inNota.value = notas || ''; inNota.placeholder = 'Nota';
  inNota.oninput = () => batchSet(rid,'notas',inNota.value);
  tdNota.appendChild(inNota);
  tr.appendChild(tdNota);

  // ── Celda Borrar ─────────────────────────────────────────────────────────
  const tdRm = document.createElement('td');
  tdRm.className = 'td-rm';
  const btnRm = document.createElement('button');
  btnRm.title = 'Quitar';
  btnRm.innerHTML = '<i class="bi bi-trash"></i>';
  btnRm.onclick = () => removeBatchRow(rid);
  tdRm.appendChild(btnRm);
  tr.appendChild(tdRm);

  buildCombobox(perfWrap, (p) => {
    const r = batchRows.find(x => x.rid === rid);
    if (!r) return;
    r.perfumeId = p ? p.id : '';
    // Lote y perfumes de combo eran del perfume anterior.
    r.loteId = null;
    r.paqueteItems = null;
    r.perfumeNombre = p ? (p.nombre || '') : '';
    r.perfumeMarca = p ? (p.marca || '') : '';
    r.talla = ''; r.precio = '';
    inPrecio.value = '';
    tdTotal.textContent = '—';
    // Actualizar opciones de talla
    const items = tallaItems(p ? p.id : '');
    tallaWrap._setItems(items);
    
    // AUTO-SELECCIONAR TALLA
    if (items.length > 0) {
      const defaultTalla = items.find(i => i.value === '5') || items[0];
      tallaWrap._setValue(defaultTalla.value);
      // En el teléfono se abre el menú de tallas (ya con 5 ml marcado): un toque
      // para cambiarla, en vez de cerrar el teclado y luego abrir el menú.
      if (items.length > 1 && window.matchMedia('(max-width: 700px)').matches && !(p && p.isPaquete && p.esPersonalizable)) {
        setTimeout(() => tallaWrap._open && tallaWrap._open(), 350);
      }
    } else {
      updateBatchResumen();
    }
    
    if (p && p.isPaquete) {
      if (p.esPersonalizable) {
        openPackageSelectionModal(p, (seleccionArray) => {
          const text = `[${seleccionArray.map(x => x.nombre).join(', ')}]`;
          inNota.value = text;
          batchSet(rid, 'notas', text);
          batchSet(rid, 'paqueteItems', seleccionArray);
        });
      } else {
        batchSet(rid, 'paqueteItems', (p.items || []).map(i => ({ id: i.id, nombre: i.nombre })));
      }
    }
  });

  return tr;
}

let batchRows = [];
// true solo cuando el registro se abrió desde la canasta (?openS=1)
let registroDesdeCanasta = false;
let batchRowCounter = 0;

function updateBatchResumen() {
  // Antes contaba también los renglones vacíos ("5 ventas" con 4 perfumes).
  const { ventas: count, clientes, total } = resumenRenglones(batchRows);
  document.getElementById('batch-count').textContent =
    `${clientes} ${clientes === 1 ? 'cliente' : 'clientes'} · ${count} ${count === 1 ? 'perfume' : 'perfumes'}`;
  document.getElementById('batch-total').textContent = '$' + total.toLocaleString('es-MX');
  // Total de cada cliente en su encabezado.
  const porTicket = totalPorTicket(batchRows);
  document.querySelectorAll('#batch-tbody tr.client-separator').forEach(sep => {
    const el = sep.querySelector('.ticket-total');
    if (el) el.textContent = '$' + (porTicket[sep.dataset.tid] || 0).toLocaleString('es-MX');
  });
  refrescarFichasClientes();
}

// ── Tickets: cada cliente es un ticket ──────────────────────────────────────
let ticketCounter = 0;
const escTicket = t => String(t ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const modoActual = () => modoDeCanal(document.getElementById('dia-canal')?.value || 'mercado');
const placeholderTicket = () => modoActual() === 'ruedas' ? 'Cliente (opcional)' : 'Nombre del cliente *';

/** Agrega el encabezado de un cliente al final de la tabla y devuelve su id. */
function crearTicket(nombre = '', { metodo = 'efectivo' } = {}) {
  const tid = 't' + (++ticketCounter);
  const tr = document.createElement('tr');
  tr.className = 'client-separator';
  tr.dataset.tid = tid;
  const op = (v, t) => `<option value="${v}"${v === metodo ? ' selected' : ''}>${t}</option>`;
  tr.innerHTML = `
    <td colspan="8">
      <div class="ticket-head">
        <i class="bi bi-person-fill"></i>
        <input class="ticket-nombre" type="text" value="${escTicket(nombre)}" placeholder="${placeholderTicket()}"
               autocomplete="off" oninput="renombrarTicket('${tid}', this.value)">
        <select class="ticket-metodo" onchange="metodoTicket('${tid}', this.value)" title="Cómo pagó">
          ${op('efectivo', 'Efectivo')}${op('transferencia', 'Transferencia')}${op('tarjeta', 'Tarjeta')}
        </select>
        <b class="ticket-total" title="Total de este cliente">$0</b>
        <button type="button" class="ticket-btn" onclick="agregarLineaATicket('${tid}')"><i class="bi bi-plus-lg"></i> Perfume</button>
        <button type="button" class="ticket-btn ticket-quitar" onclick="quitarTicket('${tid}')" title="Quitar este cliente"><i class="bi bi-x-lg"></i></button>
        <div class="ticket-cliente" hidden></div>
      </div>
    </td>`;
  document.getElementById('batch-tbody').appendChild(tr);
  return tid;
}

const sepDe = tid => document.querySelector(`#batch-tbody tr.client-separator[data-tid="${tid}"]`);

/** Agrega un perfume al final de un cliente. */
window.agregarLineaATicket = (tid, { enfocar = true } = {}) => {
  const sep = sepDe(tid);
  if (!sep) return;
  const rid = ++batchRowCounter;
  const row = {
    rid, tid, perfumeId: '', talla: '', cantidad: 1, precio: '',
    cliente: sep.querySelector('.ticket-nombre')?.value.trim() || '',
    metodoPago: sep.querySelector('.ticket-metodo')?.value || 'efectivo',
    estado: 'pagada', notas: ''
  };
  batchRows.push(row);
  let despues = sep, sig = sep.nextElementSibling;
  while (sig && !sig.classList.contains('client-separator')) { despues = sig; sig = sig.nextElementSibling; }
  const tr = buildBatchRowEl(row);
  despues.after(tr);
  updateBatchResumen();
  if (enfocar) tr.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

window.renombrarTicket = (tid, nombre) => {
  batchRows.filter(r => r.tid === tid).forEach(r => { r.cliente = nombre.trim(); });
  sepDe(tid)?.querySelector('.ticket-nombre')?.classList.remove('falta');
  pintarFichaCliente(tid);
};

// ── Clientes guardados: sugerencias al escribir el nombre ───────────────────
// Elegir uno pone el nombre tal cual lo tienes, así sus compras se juntan bajo
// el mismo cliente y su total gastado se va acumulando.
function historialCli(c) {
  const partes = [];
  if (c.compras) partes.push(`${c.compras} ${c.compras === 1 ? 'compra' : 'compras'}`);
  if (c.encargos) partes.push(`${c.encargos} ${c.encargos === 1 ? 'encargo' : 'encargos'}`);
  return partes.join(' · ') || 'sin compras';
}
function pesosCli(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-MX'); }
function totalTicket(tid) {
  return batchRows.filter(r => r.tid === tid && r.perfumeId)
    .reduce((s, r) => s + (Number(r.precio) || 0) * (Number(r.cantidad) || 1), 0);
}

/** Debajo del nombre: si ya es cliente, cuánto lleva gastado y con este ticket. */
function pintarFichaCliente(tid) {
  const sep = sepDe(tid);
  const box = sep && sep.querySelector('.ticket-cliente');
  if (!box) return;
  const c = buscarCliente(clientesConocidos, sep.querySelector('.ticket-nombre').value);
  if (!c) { box.hidden = true; box.innerHTML = ''; return; }
  const ahora = totalTicket(tid);
  box.innerHTML = `<i class="bi bi-star-fill"></i> <b>Cliente guardado</b>
    · ${historialCli(c)} · ${pesosCli(c.total)} gastado
    ${ahora ? `<span class="ticket-cliente-suma">→ ${pesosCli(c.total + ahora)} con este ticket</span>` : ''}
    ${c.ultimoPerfume ? `<small>Último: ${escTicket(c.ultimoPerfume)}</small>` : ''}`;
  box.hidden = false;
}
function refrescarFichasClientes() {
  document.querySelectorAll('#batch-tbody tr.client-separator').forEach(tr => pintarFichaCliente(tr.dataset.tid));
}

const listaCli = document.createElement('ul');
listaCli.className = 'cli-sugerencias';
listaCli.hidden = true;
document.body.appendChild(listaCli);
let cliInput = null, cliOpciones = [], cliActivo = -1;

function colocarListaCli() {
  if (!cliInput || listaCli.hidden) return;
  const r = cliInput.getBoundingClientRect();
  listaCli.style.left = Math.max(8, r.left) + 'px';
  listaCli.style.top = (r.bottom + 4) + 'px';
  listaCli.style.width = Math.max(240, r.width) + 'px';
}
function cerrarListaCli() { listaCli.hidden = true; cliActivo = -1; }
function pintarListaCli() {
  if (!cliInput) return;
  cliOpciones = sugerirClientes(clientesConocidos, cliInput.value);
  // si ya escribiste exacto el nombre de alguien, no estorba la lista
  if (!cliOpciones.length || (cliOpciones.length === 1 && buscarCliente(cliOpciones, cliInput.value))) { cerrarListaCli(); return; }
  cliActivo = -1;
  listaCli.innerHTML = cliOpciones.map((c, i) => `
    <li data-i="${i}">
      <span class="cli-nombre">${escTicket(c.nombre)}</span>
      <span class="cli-datos">${historialCli(c)} · ${pesosCli(c.total)}${c.ultimoPerfume ? ' · ' + escTicket(c.ultimoPerfume) : ''}</span>
    </li>`).join('');
  listaCli.hidden = false;
  colocarListaCli();
}
function elegirCli(i) {
  const c = cliOpciones[i];
  if (!c || !cliInput) return;
  cliInput.value = c.nombre;
  const tid = cliInput.closest('tr')?.dataset.tid;
  if (tid) window.renombrarTicket(tid, c.nombre);
  cerrarListaCli();
}
listaCli.addEventListener('mousedown', e => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  e.preventDefault();   // que el campo no pierda el foco antes de elegir
  elegirCli(+li.dataset.i);
});
document.addEventListener('focusin', e => {
  if (!e.target.matches?.('.ticket-nombre')) return;
  cliInput = e.target;
  if (cliInput.value.trim()) pintarListaCli();
});
document.addEventListener('input', e => {
  if (!e.target.matches?.('.ticket-nombre')) return;
  cliInput = e.target;
  pintarListaCli();
});
document.addEventListener('focusout', e => {
  if (e.target === cliInput) setTimeout(cerrarListaCli, 120);
});
document.addEventListener('keydown', e => {
  if (listaCli.hidden || e.target !== cliInput) return;
  const items = listaCli.querySelectorAll('li');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    cliActivo = (cliActivo + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.classList.toggle('activo', i === cliActivo));
  } else if (e.key === 'Enter' && cliActivo >= 0) {
    e.preventDefault();
    elegirCli(cliActivo);
  } else if (e.key === 'Escape') {
    cerrarListaCli();
  }
});
// Al desplazar o cambiar el tamaño (el teclado del teléfono) solo se reacomoda.
window.addEventListener('scroll', colocarListaCli, true);
window.addEventListener('resize', colocarListaCli);

window.metodoTicket = (tid, metodo) => {
  batchRows.filter(r => r.tid === tid).forEach(r => { r.metodoPago = metodo; });
};

window.quitarTicket = (tid) => {
  const conPerfume = batchRows.some(r => r.tid === tid && r.perfumeId);
  if (conPerfume && !confirm('¿Quitar este cliente y sus perfumes?')) return;
  batchRows.filter(r => r.tid === tid).map(r => r.rid).forEach(rid => window.removeBatchRow(rid));
  sepDe(tid)?.remove();
  if (!document.querySelector('#batch-tbody tr.client-separator')) window.addBatchClientSeparator();
  updateBatchResumen();
};

/** "Otro cliente": ticket nuevo con un perfume vacío listo para llenar. */
window.addBatchClientSeparator = () => {
  const nombres = [...document.querySelectorAll('#batch-tbody .ticket-nombre')].map(i => i.value);
  const tid = crearTicket(nombreTicketNuevo(modoActual(), nombres));
  window.agregarLineaATicket(tid);
  if (modoActual() !== 'ruedas') sepDe(tid)?.querySelector('.ticket-nombre')?.focus();
};

/** Compatibilidad: agrega un perfume al último cliente (o crea uno). */
window.addBatchRow = () => {
  const seps = document.querySelectorAll('#batch-tbody tr.client-separator');
  if (!seps.length) return window.addBatchClientSeparator();
  window.agregarLineaATicket(seps[seps.length - 1].dataset.tid);
};
window.addBatchRowForClient = (_nombre, btn) => {
  const tid = btn?.closest('tr')?.dataset.tid;
  if (tid) window.agregarLineaATicket(tid); else window.addBatchRow();
};

window.removeBatchRow = (rid) => {
  const target = batchRows.find(r => r.rid === rid);
  if (target && target.docId) {
    window.deletedBatchRows = window.deletedBatchRows || [];
    window.deletedBatchRows.push(target.docId);
  }
  batchRows = batchRows.filter(r => r.rid !== rid);
  const row = document.querySelector(`#batch-tbody tr[data-rid="${rid}"]`);
  // destruir portales
  row?.querySelectorAll('div').forEach(d => {
    d._destroyCombobox?.();
    d._destroy?.();
  });
  row?.remove();
  cleanupSeparators();
  updateBatchResumen();
};

function cleanupSeparators() {
  const tbody = document.getElementById('batch-tbody');
  if (!tbody) return;
  const trs = Array.from(tbody.children);
  for (let i = 0; i < trs.length; i++) {
    const tr = trs[i];
    if (tr.classList.contains('client-separator')) {
      if (tr.dataset.tid) continue;  // los clientes se quitan con su botón, no solos
      let hasData = false;
      for (let j = i + 1; j < trs.length; j++) {
        if (trs[j].classList.contains('client-separator')) break;
        if (trs[j].hasAttribute('data-rid')) {
          hasData = true; break;
        }
      }
      if (!hasData) {
        tr.remove();
      }
    }
  }
}

window.batchSet = (rid, field, value) => {
  const row = batchRows.find(r => r.rid === rid);
  if (row) row[field] = value;
  updateBatchResumen();
};

window.batchRefreshTotal = (rid) => {
  const row = batchRows.find(r => r.rid === rid);
  if (!row) return;
  const t = document.getElementById(`brow-total-${rid}`);
  if (t) {
    if (row.precio !== '' && row.precio !== undefined && row.precio !== null && row.cantidad) {
      t.textContent = '$' + ((+row.precio)*(+row.cantidad||1)).toLocaleString('es-MX');
    } else {
      t.textContent = '—';
    }
  }
  updateBatchResumen();
};

/**
 * El modal de registro cubre dos flujos distintos. Esto hace que se vea como
 * el que corresponde en vez de mostrar todos los campos siempre.
 *
 *   mercado → sobre ruedas: varios clientes, salen de la canasta.
 *   otro    → un pedido de una sola persona (entrega, encargo).
 */
window.sincronizarModoDia = (persistir = false) => {
  const canal = document.getElementById('dia-canal')?.value || 'mercado';
  const modo = modoDeCanal(canal);
  // Antes se guardaba también al abrir "Editar día": editar un día de WhatsApp
  // hacía que el siguiente registro desde la canasta saliera como WhatsApp.
  if (persistir) { try { localStorage.setItem('registroCanal', canal); } catch (e) { /* sin storage */ } }

  const inLugar = document.getElementById('dia-lugar');
  if (inLugar) inLugar.placeholder = modo === 'ruedas' ? 'Lugar (ej. Mercado Centro)' : 'Lugar de entrega (opcional)';

  document.querySelectorAll('#batch-tbody .ticket-nombre').forEach(i => { i.placeholder = placeholderTicket(); });

  const pista = document.getElementById('dia-pista');
  if (pista) {
    pista.innerHTML = modo === 'ruedas'
      ? '<i class="bi bi-people"></i> Cada cliente es un ticket; se numeran solos. Si alguno te dio su nombre, escríbelo para reconocerlo después.'
      : '<i class="bi bi-person-check"></i> Un ticket por cliente con su nombre y cómo pagó. Usa "Otro cliente" para agregar más.';
  }
};

window.openDia = () => {
  // limpiar portales previos
  document.querySelectorAll('#batch-tbody tr').forEach(tr => {
    tr.querySelectorAll('div').forEach(d => { d._destroyCombobox?.(); d._destroy?.(); });
  });
  document.getElementById('dia-fecha').value = fechaLocal();
  document.getElementById('dia-nota-global').value = '';
  document.getElementById('dia-lugar').value = '';
  let canal = 'mercado';
  try { canal = localStorage.getItem('registroCanal') || 'mercado'; } catch (e) { /* sin storage */ }
  document.getElementById('dia-canal').value = canal;
  document.getElementById('modal-dia-title').textContent = 'Registrar ventas';
  batchRows = []; batchRowCounter = 0; ticketCounter = 0; window.deletedBatchRows = [];
  registroDesdeCanasta = false;
  document.getElementById('batch-tbody').innerHTML = '';
  window.sincronizarModoDia();
  window.addBatchClientSeparator();
  updateBatchResumen();
  document.getElementById('modal-dia').classList.add('open');
  document.body.classList.add('modal-open');
};

window.closeDia = () => {
  if (batchRows.some(r => r.perfumeId) && !confirm('¿Cerrar sin guardar?')) return;
  document.querySelectorAll('#batch-tbody tr').forEach(tr => {
    tr.querySelectorAll('div').forEach(d => { d._destroyCombobox?.(); d._destroy?.(); });
  });
  document.getElementById('modal-dia').classList.remove('open');
  document.body.classList.remove('modal-open');
};

window.saveDia = async () => {
  const fechaStr   = document.getElementById('dia-fecha').value;
  const lugarStr   = document.getElementById('dia-lugar').value.trim();
  const modo = modoActual();
  const notaGlobal = document.getElementById('dia-nota-global').value.trim();
  if (!fechaStr) { toast('Pon la fecha', 'error'); return; }
  const falta = validarRegistro(batchRows, modo);
  if (falta.mensaje) {
    toast(falta.mensaje, 'error');
    const costoFalta = falta.rid && document.getElementById(`brow-costo-${falta.rid}`);
    if (costoFalta) {
      costoFalta.classList.add('falta');
      costoFalta.scrollIntoView({ behavior: 'smooth', block: 'center' });
      costoFalta.focus({ preventScroll: true });
    } else if (falta.tid) {
      const sep = sepDe(falta.tid);
      sep?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // En rojo solo si lo que falta es el nombre; si es talla o precio, solo se muestra el cliente.
      if (/nombre/.test(falta.mensaje)) {
        const inp = sep?.querySelector('.ticket-nombre');
        inp?.classList.add('falta');
        inp?.focus();
      }
    }
    return;
  }
  // Precio 0 vale (cortesía); vacío no. validarRegistro ya avisó de las incompletas.
  const validas = batchRows.filter(r => r.perfumeId && r.talla && r.precio !== '' && r.precio != null && +r.precio >= 0);
  
  if (window.blacklistCache) {
    const checkName = (name) => name && window.blacklistCache.map(n => n.toLowerCase()).includes(name.trim().toLowerCase());
    const blockedRow = validas.find(r => checkName(r.cliente));
    if (blockedRow) {
      Swal.fire({ icon: 'error', title: 'Cliente Bloqueado 🚫', text: `El cliente "${blockedRow.cliente}" en una de las ventas está en la Lista Negra.` });
      return;
    }
  }
  const [y,m,d] = fechaStr.split('-').map(Number);
  const fechaTs = new Date(y, m-1, d, 12, 0, 0).getTime();
  // Un id por cliente (ticket) de este registro: Estadísticas cuenta clientes
  // atendidos y ticket promedio con él, en vez de una venta = un cliente.
  const registroId = Date.now().toString(36);
  const btn = document.getElementById('btn-dia-save');
  btn.disabled = true; btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando…';
  try {
    const batch = writeBatch(db);
    const canalVal = document.getElementById('dia-canal').value;
    const metodoVal = 'efectivo';  // respaldo: cada cliente trae su propio método
    validas.forEach(r => {
      let p = perfumes.find(x => x.id === r.perfumeId);
      let isPaquete = false;
      if (!p && window.paquetesData) {
        p = window.paquetesData.find(x => x.id === r.perfumeId);
        if (p) isPaquete = true;
      }
      // Las ya guardadas pasan a la fecha de arriba con su misma hora.
      const creado = r.creadoEn ? moverAlDia(aMs(r.creadoEn), fechaStr) : fechaTs + (r.creadoEnOffset || 0);

      let paqueteItemsToSave = null;
      if (isPaquete) {
        let arr = r.paqueteItems;
        if (!arr || arr.length === 0) {
          if (!p?.esPersonalizable) {
            arr = p?.items || [];
          } else if (r.paqueteItemsStorefront) {
             // Just in case we pass it from the cart
             arr = r.paqueteItemsStorefront;
          }
        }
        
        if (arr && arr.length > 0) {
          paqueteItemsToSave = arr.map(item => {
            const cid = item.id && item.id !== "undefined" ? item.id : null;
            let subPerf = cid ? perfumes.find(x => x.id === cid) : null;
            if (!subPerf) subPerf = perfumes.find(x => x.nombre === item.nombre);
            
            return {
              id: subPerf ? subPerf.id : (cid || ''),
              nombre: item.nombre || '',
              // La botella de la que salió no cambia por editar o mover el día.
              loteId: item.loteId || window.getSmartLoteId(subPerf, creado)
            };
          });
        }
      }
      let finalNotas = r.notas || '';
      if (notaGlobal) {
        finalNotas = finalNotas ? (finalNotas + ' | ' + notaGlobal) : notaGlobal;
      }
      
      // El cliente y el método de pago vienen del ticket de cada línea.
      let finalCliente = (r.cliente || '').trim();
      const clienteId = clienteIdPara(finalCliente, fechaStr);
      
      const dataObj = {
        perfumeId: r.perfumeId,
        perfumeNombre: (p && p.nombre) || r.perfumeNombre || '',
        // Los combos no tienen marca: undefined hacía que Firestore rechazara TODO el registro.
        perfumeMarca: isPaquete ? 'Combos Fitoscents' : ((p && p.marca) || r.perfumeMarca || ''),
        talla: r.talla,
        cantidad: +r.cantidad || 1,
        precio: +r.precio || 0,
        cliente: finalCliente,
        clienteId: clienteId,
        estado: r.estado,
        notas: finalNotas,
        canal: r.docId ? (r.canalOriginal || canalVal) : canalVal,
        metodoPago: r.metodoPago || metodoVal,
        lugar: r.docId ? (r.lugarOriginal ?? lugarStr) : lugarStr,
        creadoEn: creado,
        loteId: r.loteId || window.getSmartLoteId(p, creado),
        reforzada: r.reforzada || false,
        basePrecio: r.basePrecio || 0
      };
      if (r.tid) dataObj.ticketId = `${fechaStr}-${registroId}-${r.tid}`;
      let ref;
      if (r.docId) {
        ref = doc(db, 'ventas', r.docId);
        // Retain original creation date if it's an update
      } else {
        ref = doc(collection(db, 'ventas'));
      }

      if (paqueteItemsToSave) {
        dataObj.paqueteItems = paqueteItemsToSave;
      }
      // Lo que costó una botella completa (lo pide el POS); antes nunca se guardaba.
      if (r.costoCompleto != null && r.costoCompleto !== '') dataObj.costoCompleto = +r.costoCompleto;
      // La sellada no sale de la botella abierta (como en Editar venta).
      if (esSellada(r.talla) && !r.loteId) delete dataObj.loteId;

      r._tempDataObj = dataObj; // save for overflow check
      batch.set(ref, dataObj, { merge: true });
    });
    
    if (window.deletedBatchRows && window.deletedBatchRows.length > 0) {
      window.deletedBatchRows.forEach(id => {
        batch.delete(doc(db, 'ventas', id));
      });
    }
    
    await batch.commit();
    toast(`${validas.length} venta${validas.length>1?'s':''} guardada${validas.length>1?'s':''}`, 'success');
    
    // Check overflow for batch
    const restarAccesorio = new Map();
    validas.forEach(r => {
      const dataObj = r._tempDataObj; // We need to store it temporarily to check
      if (dataObj && !r.docId) {
        if (dataObj.paqueteItems) {
          dataObj.paqueteItems.forEach(sub => {
             let ml = parseInt((dataObj.talla||'').replace('Paquete ','')) || parseInt(dataObj.talla) || 0;
             if(ml > 0 && window.checkLoteOverflow) window.checkLoteOverflow(sub.id, sub.loteId, ml * (+dataObj.cantidad||1));
          });
        } else if (dataObj.perfumeId) {
          let isAccesorio = window.accesoriosData && window.accesoriosData.find(x => x.id === dataObj.perfumeId);
          if (isAccesorio) {
            restarAccesorio.set(dataObj.perfumeId, (restarAccesorio.get(dataObj.perfumeId) || 0) + (+dataObj.cantidad || 1));
          } else {
            if (['2','3','5','10','30'].includes(dataObj.talla)) {
              if (window.checkLoteOverflow) window.checkLoteOverflow(dataObj.perfumeId, dataObj.loteId, parseInt(dataObj.talla) * (+dataObj.cantidad||1));
            }
          }
        }
      }
    });
    // Agotado / por acabarse según lo que quede en cada botella. Antes solo el
    // "Resto" marcaba agotado (aunque hubiera otra botella nueva) y vender
    // decants hasta vaciarla no marcaba nada.
    const guardadas = validas.filter(r => r._tempDataObj).map(r => ({ ...r._tempDataObj, id: r.docId || undefined }));
    revisarStock(guardadas.flatMap(v => v.paqueteItems ? v.paqueteItems.map(s => s.id) : [v.perfumeId]), guardadas);
    // Una sola resta por accesorio, después de juntar todas las líneas (antes
    // estaba dentro del recorrido de combos: sin combos no bajaba el stock y con
    // varios combos lo bajaba de más). Sin pasar de 0, como antes.
    restarAccesorio.forEach((cant, id) => {
      const a = window.accesoriosData && window.accesoriosData.find(x => x.id === id);
      const quitar = a ? Math.min(cant, Math.max(0, a.stock || 0)) : cant;
      if (!quitar) return;
      updateDoc(doc(db, 'accesorios', id), { stock: increment(-quitar) })
        .then(() => { if (a) a.stock = (a.stock || 0) - quitar; })
        .catch(e => console.error('No se pudo descontar el accesorio', e));
    });

    document.getElementById('modal-dia').classList.remove('open');
    document.body.classList.remove('modal-open');
    // La canasta solo se toca si este registro salió de ella, y solo se quitan
    // las líneas que se acaban de guardar. Antes se vaciaba SIEMPRE: registrar
    // un pedido aparte a media jornada borraba la canasta del sobre ruedas.
    if (registroDesdeCanasta) {
      let canasta = [];
      try { canasta = JSON.parse(localStorage.getItem('posCart') || '[]'); } catch (e) { canasta = []; }
      const resto = canastaRestante(canasta, validas.map(r => r.canastaKey).filter(Boolean));
      if (resto.length) {
        localStorage.setItem('posCart', JSON.stringify(resto));
      } else {
        localStorage.removeItem('posCart');
        if (window.resetPosCliente) window.resetPosCliente();
      }
      registroDesdeCanasta = false;
    }
    if(window.renderPosCart) window.renderPosCart();
    loadAll();
  } catch(e) {
    toast('Error al guardar: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-cloud-upload"></i> Guardar todo';
  }
};

onAuthStateChanged(auth, user => {
  if (user) loadAll();
});

// ── Interceptar Creación de Sobre Ruedas desde Canasta se movió a loadAll() ──

window.openPackageSelectionModal = (p, onComplete, selectedMl = null) => {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay open';
  overlay.style.zIndex = '99999';
  
  const max = p.maxSeleccion || 3;
  const targetMl = selectedMl || p.ml || '5';
  
  let itemsHTML = (p.items||[]).map((i) => {
    let pxStr = '';
    let fullPerf = perfumes.find(x => x.id === i.id);
    if (!fullPerf) fullPerf = perfumes.find(x => x.nombre === i.nombre);
    if (fullPerf && fullPerf.precios && fullPerf.precios[targetMl]) {
      pxStr = ` <span style="color:var(--text-faint); font-weight:normal; margin-left:auto; font-size:13px;">$${fullPerf.precios[targetMl]}</span>`;
    }
    return `
    <label style="display:flex;align-items:center;gap:10px;padding:8px;background:var(--bg-card2);border-radius:8px;cursor:pointer;border:1px solid rgba(255,255,255,0.05)">
      <input type="checkbox" class="pkg-custom-chk" value="${i.nombre}" data-id="${i.id}" data-max="${max}" style="width:18px;height:18px;accent-color:var(--gold)">
      <span style="font-size:14px;color:var(--text-primary)">${i.nombre} <small style="color:var(--text-muted)">(${i.marca||''})</small></span>
      ${pxStr}
    </label>
    `;
  }).join('');

  overlay.innerHTML = `
    <div class="modal-box" style="max-width:400px">
      <div class="modal-header">
        <h3 style="margin:0;font-size:16px;color:var(--gold)">📦 ${p.nombre}</h3>
        <button class="btn-icon close-pkg-modal"><i class="bi bi-x-lg"></i></button>
      </div>
      <div class="modal-body">
        <p style="font-size:13px;color:var(--text-muted);margin-bottom:12px">Elige <strong>${max}</strong> perfumes de la lista:</p>
        <div style="display:flex;flex-direction:column;gap:8px;max-height:300px;overflow-y:auto;padding-right:4px">
          ${itemsHTML}
        </div>
      </div>
      <div class="modal-footer" style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border)">
        <button class="btn btn-primary" id="btn-pkg-confirm" style="width:100%">Confirmar Selección</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const checkboxes = overlay.querySelectorAll('.pkg-custom-chk');
  checkboxes.forEach(chk => {
    chk.addEventListener('change', () => {
      const checked = overlay.querySelectorAll('.pkg-custom-chk:checked');
      if (checked.length > max) {
        chk.checked = false;
        toast(`Solo puedes elegir ${max}`, 'warning');
      }
    });
  });

  const close = () => overlay.remove();
  overlay.querySelector('.close-pkg-modal').onclick = close;
  overlay.querySelector('#btn-pkg-confirm').onclick = () => {
    const checked = overlay.querySelectorAll('.pkg-custom-chk:checked');
    if (checked.length < max) {
      toast(`Selecciona ${max} perfumes`, 'warning');
      return;
    }
    const result = Array.from(checked).map(c => ({ id: c.dataset.id, nombre: c.value }));
    onComplete(result);
    close();
  };
};

/**
 * Tras guardar ventas: si la botella en uso se acabó o le queda poco, el
 * perfume pasa solo a agotado o por acabarse (estado-stock.js). Solo sube: si
 * faltan ventas por registrar, no te quita un agotado puesto a mano.
 * @param {string[]} ids        Perfumes tocados (los de un paquete también).
 * @param {object[]} guardadas  Las ventas recién guardadas (con `id` si eran edición).
 */
async function revisarStock(ids, guardadas) {
  const reemplazadas = new Set(guardadas.map(v => v.id).filter(Boolean));
  const todas = [...ventas.filter(v => !reemplazadas.has(v.id)), ...guardadas];
  // Con la merma (merma.js), el "por acabarse" llega cuando de verdad queda poco.
  const general = mermaGeneral(perfumes, todas);
  for (const id of new Set(ids.filter(Boolean))) {
    const p = perfumes.find(x => x.id === id);
    if (!p) continue;   // accesorios y perfumes manuales
    const { merma } = mermaPara(p, todas, [], general);
    const nuevo = siguienteEstado(p.estadoStock, estadoStockAuto(p, todas, [], { merma }).estado, { soloSubir: true });
    if (!nuevo) continue;
    try {
      await updateDoc(doc(db, 'perfumes', id), { estadoStock: nuevo });
      p.estadoStock = nuevo;
      toast(nuevo === 'agotado' ? `${p.nombre}: se acabó la botella, quedó como agotado` : `${p.nombre}: le queda poco, quedó como por acabarse`, 'info');
    } catch (e) { console.error('No se pudo actualizar el stock', e); }
  }
}

window.checkLoteOverflow = (perfId, loteId, mlToSell) => {
  if (!perfumes || !ventas) return;
  const p = perfumes.find(x => x.id === perfId);
  if (!p || !p.lotes) return;
  const l = p.lotes.find(x => x.id === loteId);
  if (!l) return;
  
  let totalMl = 0;
  let hasResto = false;
  ventas.forEach(v => {
    if (v.perfumeId === perfId && v.loteId === loteId) {
       if (v.talla === 'Resto') hasResto = true;
       else if (v.talla !== 'Completo' && v.talla !== 'Otro') {
         const t = parseFloat(v.talla);
         if (!isNaN(t) && t > 0) totalMl += t * (+v.cantidad||1);
       }
    } else if (v.paqueteItems) {
       const sub = v.paqueteItems.find(i => i.id === perfId);
       if (sub && sub.loteId === loteId) {
          let ml = 0;
          if (v.talla && v.talla.startsWith('Paquete ')) ml = parseInt(v.talla.replace('Paquete ',''));
          else ml = parseInt(v.talla || '0');
          if (!isNaN(ml)) totalMl += ml * (+v.cantidad||1);
       }
    }
  });
  
  const maxCap = parseFloat(l.tamano) || 100;
  if (hasResto) totalMl = maxCap;
  
  if (totalMl + mlToSell > maxCap) {
    setTimeout(() => {
      toast(`⚠️ La botella activa de ${p.nombre} ha superado su límite de ml. ¡Considera crear una nueva en el catálogo!`, 'warning');
    }, 1500);
  }
};


window.openEditarDia = () => {
  const select = document.getElementById('s-dia-editar');
  if (!select) return;
  
  const dates = new Set();
  ventas.forEach(v => {
    if (v.creadoEn) {
      let d = v.creadoEn;
      if (typeof d.toDate === 'function') d = d.toDate();
      else d = new Date(d); // Handles number or string
      
      if (!isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        dates.add(`${yyyy}-${mm}-${dd}`);
      }
    }
  });
  
  const sortedDates = Array.from(dates).sort().reverse();
  
  select.innerHTML = '<option value="">-- Selecciona --</option>' + sortedDates.map(d => {
    const [y, m, day] = d.split('-');
    const dateObj = new Date(y, parseInt(m)-1, day);
    return `<option value="${d}">${dateObj.toLocaleDateString('es-MX', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</option>`;
  }).join('');
  
  document.getElementById('modal-select-dia').classList.add('open');
  document.body.classList.add('modal-open');
};

window.loadDiaSeleccionado = () => {
  const val = document.getElementById('s-dia-editar').value;
  if (!val) {
    toast('Selecciona un día', 'warning');
    return;
  }
  document.getElementById('modal-select-dia').classList.remove('open');
  document.body.classList.remove('modal-open');
  editarGrupoDia(val);
};

window.editarGrupoDia = (fechaStr) => {
  const targetDate = new Date(fechaStr + 'T12:00:00'); // avoid timezone shifts
  
  const vdia = ventas.filter(v => {
    if (!v.creadoEn) return false;
    let d = v.creadoEn;
    if (typeof d.toDate === 'function') d = d.toDate();
    else if (typeof d === 'number') d = new Date(d);
    const dstr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    return dstr === fechaStr;
  });
  
  document.getElementById('modal-dia-title').textContent = `Editando Día: ${targetDate.toLocaleDateString('es-MX')}`;
  
  batchRows = []; batchRowCounter = 0; ticketCounter = 0; window.deletedBatchRows = [];
  registroDesdeCanasta = false;
  document.getElementById('batch-tbody').innerHTML = '';
  
  document.getElementById('dia-fecha').value = fechaStr;
  // Use first common properties for global fields if available
  // La nota del registro anterior no debe pegarse a las ventas de este día.
  document.getElementById('dia-nota-global').value = '';
  if (vdia.length > 0) {
    const first = vdia[0];
    // El canal y el lugar de aquí arriba solo aplican a líneas NUEVAS; las ya
    // guardadas conservan los suyos. 'consignacion' no está en el selector.
    const selCanal = document.getElementById('dia-canal');
    selCanal.value = first.canal || 'mercado';
    if (!selCanal.value) selCanal.value = 'mercado';
    document.getElementById('dia-lugar').value = first.lugar || '';
    window.sincronizarModoDia();
  }
  
  vdia.sort((a,b) => (a.cliente || '').localeCompare(b.cliente || ''));
  let lastClient = null;
  let tidActual = null;
  
  vdia.forEach(v => {
    const rid = ++batchRowCounter;
    // For packages, try to reconstruct the package name if it matches, else it will just use custom/other.
    // For simplicity, we assign the perfumeId directly
    let isPaquete = window.paquetesData && window.paquetesData.some(x => x.id === v.perfumeId);
    let pName = v.perfumeNombre || '';
    if (isPaquete && pName.includes('[')) {
       // Extract the actual package name for UI
       pName = pName.split(' [')[0];
    }
    
    const pId = v.perfumeId || 'custom';
    
    const cName = v.cliente || 'Cliente (Sin Nombre)';
    if (cName !== lastClient) {
       tidActual = crearTicket(v.cliente || '', { metodo: v.metodoPago || 'efectivo' });
       lastClient = cName;
    }
    
    let isReforzada = v.reforzada || false;
    let basePrecio = v.basePrecio || 0;
    if (!v.hasOwnProperty('reforzada')) {
      const items = tallaItems(pId);
      const found = items.find(i => i.value === v.talla);
      if (found && found.precio) {
        basePrecio = found.precio;
        if (+v.precio > found.precio) {
          isReforzada = true;
        }
      }
    }
    
    const row = { 
      rid, docId: v.id, perfumeId: pId, talla: v.talla, 
      cantidad: v.cantidad || 1, precio: v.precio, 
      cliente: v.cliente || '', tid: tidActual, metodoPago: v.metodoPago || 'efectivo', estado: v.estado || 'pagada', 
      notas: v.notas || '', creadoEn: v.creadoEn,
      loteId: v.loteId, reforzada: isReforzada,
      basePrecio: basePrecio,
      // Lo guardado se conserva tal cual: antes se reescribía con datos de hoy.
      perfumeNombre: v.perfumeNombre || '', perfumeMarca: v.perfumeMarca || '',
      paqueteItems: v.paqueteItems || null,
      canalOriginal: v.canal || '', lugarOriginal: v.lugar ?? '',
      costoCompleto: v.costoCompleto
    };
    
    batchRows.push(row);
    const tr = buildBatchRowEl(row);
    tr.dataset.rid = rid;
    document.getElementById('batch-tbody').appendChild(tr);
    
    // Fill UI components
    setTimeout(() => {
      const inpPerf = tr.querySelector('td:nth-child(1) input');
      let dName = (pId === 'custom') ? (v.perfumeNombre || 'Otro (Manual)') : `${pName} · ${v.perfumeMarca||''}`;
      if(inpPerf) inpPerf.value = dName;
      
      const tallaWrap = tr.querySelector('td:nth-child(2) div');
      // Lo que de verdad se cobró. _setValue(talla) recalcula el precio con el
      // catálogo de HOY y lo escribía encima: editar un día cambiaba ventas viejas.
      const precioCobrado = row.precio;
      if(tallaWrap && tallaWrap._setItems) {
        tallaWrap._setItems(tallaItems(pId));
        tallaWrap._setValue(row.talla);
        row.precio = precioCobrado;
        
        // Restore checkbox state visually
        const refChk = tr.querySelector('td:nth-child(2) input[type="checkbox"]');
        if (refChk && row.reforzada) {
          refChk.checked = true;
          // Re-assign row.reforzada since _setValue might have reset it
          const r = batchRows.find(x => x.rid === rid);
          if (r) {
            r.reforzada = true;
            r.basePrecio = row.basePrecio;
          }
        }
      }
      
      const estadoWrap = tr.querySelector('.td-estado div');
      if(estadoWrap && estadoWrap._setValue) {
        estadoWrap._setValue(row.estado);
      }
      
      const inPrecio = tr.querySelector('.td-precio input');
      row.precio = precioCobrado;
      if(inPrecio) inPrecio.value = precioCobrado;
      batchRefreshTotal(rid);
    }, 50);
  });
  
  document.getElementById('modal-dia').classList.add('open');
  document.body.classList.add('modal-open');
  updateBatchResumen();
};
