import { db, collection, getDocs, doc, getDoc, updateDoc, writeBatch, auth, onAuthStateChanged } from './firebase-config.js';
import { renderSidebar } from '../../admin/sidebar.js';
import { esClienteTemporal, claveCliente } from './clientes-util.js';
import { topVendidos, sinMovimiento, aMs } from './alertas.js';
import { contextoRentabilidad, resumenGanancia, clientesAtendidos, rentabilidadPorBotella, consumoDePerfume, consumoPorBotella } from './rentabilidad.js';
import { sumarVisitas } from './visitas.js';
import { piezasFueraDeBotella, costoProbadores } from './puntos-externos.js';
import { estadoStockAuto, siguienteEstado, estadoDesfasado, esBajada } from './estado-stock.js?v=3';
import { aplicarMovimientos } from './lotes.js?v=3';
import { analizarBotellas, hayHallazgos, lotesConFechas } from './analisis-botellas.js';
import { mermaGeneral, mermaPara, usadoConMerma } from './merma.js';

/**
 * La merma de cada perfume (merma.js) con lo que está cargado: la suya si ya
 * se terminó alguna botella, si no tu promedio. Se arma una vez por pintada.
 */
function calculadoraMerma(consignados) {
  const general = mermaGeneral(perfumes, ventas, consignados);
  const cache = new Map();
  return p => {
    if (!cache.has(p.id)) cache.set(p.id, mermaPara(p, ventas, consignados, general));
    return cache.get(p.id);
  };
}
const pctMerma = m => `${Math.round(m * 100)}%`;
import { toast } from './toast.js';
import {
  GENEROS, SIN_GENERO, piezasVendidas, filtrarPiezas, resumenPorGenero, rankingPerfumes,
  tallasPorGenero, porDiaSemana, periodoAnterior, cambioPct, observaciones, TALLAS_DECANT,
} from './estadisticas-ventas.js?v=3';

let ventas = [];
let ventasFiltradas = [];
let perfumes = [];
let costosOp = { botella: 0, etiqueta: 0, bolsa: 0 };
let accesorios = [];
let visitasPorDia = {};
let puntos = [];
let piezasTodas = [];   // cada decant o botella vendida (estadisticas-ventas.js)
let ctxRent = null;
let chartTallasObj = null;
let chartTopObj = null;
let chartTendenciaObj = null;
let chartCanalesObj = null;
let chartMarcasObj = null;
let chartMetodosObj = null;

document.addEventListener('DOMContentLoaded', () => {
  renderSidebar('estadisticas');
  onAuthStateChanged(auth, (user) => {
    if (user) window.loadData();
  });
});

window.loadData = async () => {
  const btn = document.getElementById('btn-actualizar-stats');
  if(btn) btn.innerHTML = '<i class="bi bi-hourglass-split"></i>';
  
  try {
    const [vs, ps, confSnap, accSnap, visSnap, consSnap, encSnap, compSnap] = await Promise.all([
      getDocs(collection(db, 'ventas')),
      getDocs(collection(db, 'perfumes')),
      getDoc(doc(db, 'config', 'costosOperativos')).catch(() => null),
      getDocs(collection(db, 'accesorios')).catch(() => null),
      getDocs(collection(db, 'visitas')).catch(() => null),
      getDocs(collection(db, 'consignaciones')).catch(() => null),
      // perfumes completos: encargos entregados y el catálogo (para su género)
      getDocs(collection(db, 'ordenes_completos')).catch(() => null),
      getDocs(collection(db, 'perfumes_completos')).catch(() => null)
    ]);
    accesorios = [];
    if (accSnap) accSnap.forEach(d => accesorios.push({ id: d.id, ...d.data() }));
    puntos = [];
    if (consSnap) consSnap.forEach(d => puntos.push({ id: d.id, ...d.data() }));
    visitasPorDia = {};
    if (visSnap) visSnap.forEach(d => { visitasPorDia[d.id] = d.data(); });
    
    ventas = []; vs.forEach(d => {
      const data = d.data();
      // creadoEn siempre en ms: las ventas del modal viejo traen Timestamp y
      // caían en un "NaN/NaN" de la tendencia.
      if (data.estado !== 'cancelada') ventas.push({ id: d.id, ...data, creadoEn: aMs(data.creadoEn) || data.creadoEn });
    });
    
    let marcasSet = new Set();
    perfumes = []; ps.forEach(d => {
      const p = { id: d.id, ...d.data() };
      perfumes.push(p);
      if (p.marca) marcasSet.add(p.marca);
    });
    
    const marcaSel = document.getElementById('f-marca');
    if (marcaSel) {
      const prevVal = marcaSel.value;
      marcaSel.innerHTML = '<option value="">Todas las marcas</option>' + 
        Array.from(marcasSet).sort().map(m => `<option value="${m}">${m}</option>`).join('');
      marcaSel.value = prevVal;
    }
    
    if (confSnap && confSnap.exists()) {
      costosOp = confSnap.data();
    }
    ctxRent = contextoRentabilidad({ perfumes, accesorios, costosOp, ventas });
    const encargos = [], completos = [];
    if (encSnap) encSnap.forEach(d => encargos.push(d.data()));
    if (compSnap) compSnap.forEach(d => completos.push({ id: d.id, ...d.data() }));
    piezasTodas = piezasVendidas(ventas, { perfumes, completos, encargos, ctx: ctxRent });
    
    aplicarFiltroFecha();
  } catch(e) {
    console.error("Error loading stats:", e);
  } finally {
    if(btn) btn.innerHTML = '<i class="bi bi-arrow-clockwise"></i>';
  }
};

let periodoDesde = 0;

function aplicarFiltroFecha() {
  const periodo = document.getElementById('f-periodo-global')?.value || '30';
  const now = Date.now();
  let desde = 0;
  
  if (periodo === 'hoy') desde = new Date().setHours(0,0,0,0);
  else if (periodo === '7') desde = now - 7 * 86400000;
  else if (periodo === '30') desde = now - 30 * 86400000;
  else if (periodo === 'mes') {
    const d = new Date();
    desde = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }
  else if (periodo === 'anio') {
    const d = new Date();
    desde = new Date(d.getFullYear(), 0, 1).getTime();
  }
  
  periodoDesde = desde;
  if (desde > 0) {
    ventasFiltradas = ventas.filter(v => aMs(v.creadoEn) >= desde);
  } else {
    ventasFiltradas = [...ventas];
  }
  
  const label = document.getElementById('trend-label');
  if (label) {
    const pText = document.getElementById('f-periodo-global').options[document.getElementById('f-periodo-global').selectedIndex].text;
    label.textContent = `(${pText})`;
  }
  
  renderKPIs();
  renderCharts();
  renderProfitability();
  renderTopClientes();
  renderAlertasInventario();
  renderDecisiones();
  renderMovimiento();
  document.querySelectorAll('.esq-grafica').forEach(el => el.classList.remove('esq-grafica'));
}

// Cambiar de periodo no necesita volver a leer Firestore: los datos ya están.
document.addEventListener('click', (e) => {
  const chip = e.target.closest('.periodo');
  if (!chip) return;
  document.querySelectorAll('.periodo').forEach(b => b.classList.toggle('on', b === chip));
  const sel = document.getElementById('f-periodo-global');
  if (sel) sel.value = chip.dataset.p;
  if (ventas.length || perfumes.length) aplicarFiltroFecha();
});

const mxn = n => (n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Listas con "Ver todos": antes se cortaban en 6 y 8 ("y 47 más") sin poder verlas.
const abiertas = new Set();
function listaConVerTodos(el, clave, items, fila, n, vacio) {
  if (!el) return;
  if (!items.length) { el.innerHTML = `<div class="dec-vacio">${vacio}</div>`; return; }
  const todas = abiertas.has(clave);
  el.innerHTML = `<div class="${todas ? 'lista-larga' : ''}">${(todas ? items : items.slice(0, n)).map(fila).join('')}</div>`
    + (items.length > n ? `<button type="button" class="ver-todos" data-lista="${clave}">${todas ? 'Ver menos' : `Ver los ${items.length} (${items.length - n} más)`}</button>` : '');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lista]');
  if (!b) return;
  const k = b.dataset.lista;
  if (abiertas.has(k)) abiertas.delete(k); else abiertas.add(k);
  if (k === 'mov') renderMovimiento(); else renderDecisiones();
});

function renderDecisiones() {
  const top = topVendidos(ventasFiltradas, 0, Infinity).sort((a, b) => b.total - a.total);
  listaConVerTodos(document.getElementById('dec-top'), 'top', top, (t, i) => `
          <div class="dec-item">
            <strong>${i + 1}. ${escHtml(t.nombre)}</strong>
            <span>${t.unidades} pzs · <em>${mxn(t.total)}</em></span>
          </div>`, 6, 'Sin ventas en este periodo.');

  const quietos = sinMovimiento(perfumes, ventas, Date.now(), 30);
  listaConVerTodos(document.getElementById('dec-quietos'), 'quietos', quietos, q => `
          <div class="dec-item">
            <strong>${escHtml(q.nombre)}</strong>
            <span>${q.dias === null ? 'nunca se ha vendido' : `hace ${q.dias} días`}</span>
          </div>`, 8, 'Todo lo que tienes se está moviendo.');
}

// ── Qué se mueve ────────────────────────────────────────────────────────────
let movTipo = 'decant', movGenero = '', movBuscar = '';
let movTalla = 0;        // 0 = todos los tamaños
let movUnisex = true;    // en Hombre y Mujer también salen los unisex, marcados
const ETIQ_GEN = { Caballero: 'Hombre', Dama: 'Mujer', Unisex: 'Unisex', [SIN_GENERO]: 'Sin género' };
const fechaCorta = t => t ? new Date(t).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '—';

function renderMovimiento() {
  const cont = document.getElementById('mov');
  if (!cont) return;
  const ahora = Date.now();
  const talla = movTipo === 'completo' ? 0 : movTalla;
  const enPeriodo = filtrarPiezas(piezasTodas, { desde: periodoDesde, tipo: movTipo, ml: talla });
  const ant = periodoAnterior(periodoDesde, ahora);
  const resumen = resumenPorGenero(enPeriodo);
  const resumenAnt = ant ? resumenPorGenero(filtrarPiezas(piezasTodas, { ...ant, tipo: movTipo, ml: talla })) : null;
  // Los unisex los usan hombres y mujeres: con la casilla, salen en los dos (marcados).
  const sumaUnisex = movUnisex && (movGenero === 'Caballero' || movGenero === 'Dama');
  document.getElementById('mov-unisex-wrap').hidden = !(movGenero === 'Caballero' || movGenero === 'Dama');
  document.getElementById('mov-talla').hidden = movTipo === 'completo';
  const unidad = movTipo === 'completo' ? 'botellas' : movTipo === 'decant' ? 'decants' : 'piezas';

  // Tarjetas por género
  const generos = [...GENEROS, ...(resumen[SIN_GENERO].piezas ? [SIN_GENERO] : [])];
  document.getElementById('mov-generos').innerHTML = generos.map(g => {
    const r = resumen[g];
    const pct = resumen.total.piezas ? Math.round((r.piezas / resumen.total.piezas) * 100) : 0;
    const c = resumenAnt ? cambioPct(r.piezas, resumenAnt[g].piezas) : null;
    const cambio = c === null ? '' : `<span class="cambio ${c >= 0 ? 'sube' : 'baja'}" title="Contra el periodo anterior del mismo largo">${c >= 0 ? '▲' : '▼'} ${Math.abs(c)}%</span>`;
    return `<button type="button" class="gen-card${movGenero === g ? ' on' : ''}" data-gen="${g}">
      <div class="gen-tit"><span>${ETIQ_GEN[g]}</span>${cambio}</div>
      <div class="gen-num">${r.piezas}<small>${r.piezas === 1 ? unidad.slice(0, -1) : unidad}</small></div>
      <div class="gen-sub">${mxn(r.importe)}${r.ml ? ` · ${Math.round(r.ml)} ml` : ''} · ${r.perfumes} ${r.perfumes === 1 ? 'perfume' : 'perfumes'}</div>
      <div class="gen-barra"><span style="width:${pct}%"></span></div>
      <div class="gen-sub" style="margin-top:4px">${pct}% de lo vendido</div>
    </button>`;
  }).join('');

  // Ranking completo
  const piezasGen = filtrarPiezas(enPeriodo, { genero: movGenero, conUnisex: sumaUnisex });
  let rank = rankingPerfumes(piezasGen).map((r, i) => ({ ...r, pos: i + 1 }));
  const q = movBuscar.trim().toLowerCase();
  if (q) rank = rank.filter(r => `${r.nombre} ${r.marca}`.toLowerCase().includes(q));
  document.getElementById('mov-rank-tit').textContent =
    `${movGenero ? `De ${ETIQ_GEN[movGenero].toLowerCase()}${sumaUnisex ? ' + unisex' : ''}` : 'Todos'}${talla ? ` · ${talla} ml` : ''}: ${rank.length} ${rank.length === 1 ? 'perfume' : 'perfumes'}`;
  const todas = abiertas.has('mov') || !!q;
  const visibles = todas ? rank : rank.slice(0, 10);
  const conMl = movTipo !== 'completo';
  document.getElementById('mov-ranking').innerHTML = rank.length ? `
    <table class="rank">
      <thead><tr><th>#</th><th>Perfume</th><th class="num">${unidad === 'botellas' ? 'Botellas' : 'Piezas'}</th>${conMl ? '<th class="num">ml</th>' : ''}<th class="num">Dinero</th><th class="num">Última</th></tr></thead>
      <tbody>${visibles.map(r => `
        <tr class="${r.pos <= 5 ? 'top' : ''}">
          <td class="pos">${r.pos <= 3 ? ['🥇', '🥈', '🥉'][r.pos - 1] : r.pos}</td>
          <td class="nom"><strong>${escHtml(r.nombre)}</strong><small>${escHtml(r.marca)}${!movGenero || (sumaUnisex && r.genero === 'Unisex') ? `<span class="chip-gen ${r.genero}">${ETIQ_GEN[r.genero]}</span>` : ''}${movTipo === '' ? ` · ${r.tipo === 'completo' ? 'botella' : 'decant'}` : ''}</small>${!talla ? tallasDeFila(r) : ''}</td>
          <td class="num">${r.piezas}</td>${conMl ? `<td class="num">${Math.round(r.ml) || '—'}</td>` : ''}
          <td class="num">${mxn(r.importe)}</td>
          <td class="num">${fechaCorta(r.ultima)}</td>
        </tr>`).join('')}</tbody>
    </table>${!q && rank.length > 10 ? `<button type="button" class="ver-todos" data-lista="mov">${todas ? 'Ver solo el top 10' : `Ver la lista completa (${rank.length})`}</button>` : ''}`
    : `<div class="dec-vacio">${q ? 'Ningún perfume con ese nombre.' : 'Sin ventas en este periodo.'}</div>`;

  // Tallas por género (solo decants). Siempre con todos los tamaños, aunque
  // arriba se elija uno: la columna elegida se marca.
  const tallasWrap = document.getElementById('mov-tallas-wrap');
  tallasWrap.hidden = movTipo === 'completo';
  if (!tallasWrap.hidden) {
    const t = tallasPorGenero(filtrarPiezas(piezasTodas, { desde: periodoDesde, tipo: movTipo }));
    const filas = [...GENEROS, SIN_GENERO].filter(g => (!movGenero || g === movGenero || (sumaUnisex && g === 'Unisex'))
      && TALLAS_DECANT.some(k => t[g][k]));
    document.getElementById('mov-tallas').innerHTML = filas.length ? `<table class="tallas-tabla">
      <thead><tr><th></th>${TALLAS_DECANT.map(k => `<th class="${k === talla ? 'sel' : ''}">${k} ml</th>`).join('')}<th>Total</th></tr></thead>
      <tbody>${filas.map(g => {
        const vals = TALLAS_DECANT.map(k => t[g][k]);
        const max = Math.max(...vals);
        const suma = vals.reduce((a, b) => a + b, 0);
        return `<tr><td>${ETIQ_GEN[g]}</td>${vals.map((v, i) => `<td class="${v && v === max ? 'max' : ''}${TALLAS_DECANT[i] === talla ? ' sel' : ''}" title="${suma ? Math.round((v / suma) * 100) : 0}% de sus decants">${v || '—'}</td>`).join('')}<td class="tot">${suma}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="dec-vacio">Sin decants en este periodo.</div>';
  }

  // Observaciones: lo que vale la pena notar con estos mismos filtros.
  const antGen = ant ? filtrarPiezas(piezasTodas, { ...ant, tipo: movTipo, ml: talla, genero: movGenero, conUnisex: sumaUnisex }) : null;
  const obs = observaciones(piezasGen, { anteriores: antGen });
  document.getElementById('mov-obs').innerHTML = obs.length ? `<h4><span><i class="bi bi-lightbulb" style="color:var(--accent)"></i> Observaciones</span></h4>
    <ul class="mov-obs-lista">${obs.map(o => `<li><i class="bi ${o.icono}" aria-hidden="true"></i><span>${escHtml(o.texto)}</span></li>`).join('')}</ul>` : '';

  // Día de la semana
  const dias = porDiaSemana(piezasGen);
  const maxDia = Math.max(...dias.map(d => d.piezas), 0);
  document.getElementById('mov-dias').innerHTML = maxDia ? dias.map(d => `
    <div class="dia${d.piezas === maxDia ? ' mejor' : ''}">
      <span>${d.dia}</span>
      <div class="barra"><span style="width:${Math.round((d.piezas / maxDia) * 100)}%"></span></div>
      <small>${d.piezas} · ${mxn(d.importe)}</small>
    </div>`).join('') : '<div class="dec-vacio">Sin ventas en este periodo.</div>';
}

/** "5 ml ×20 · 10 ml ×8": cuántos de cada tamaño, del que más al que menos. */
function tallasDeFila(r) {
  const t = Object.entries(r.porTalla || {}).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return t.length > 0 && r.tipo === 'decant'
    ? `<span class="tallas-fila">${t.map(([k, n]) => `<span class="chip-talla">${k} ml <b>×${n}</b></span>`).join('')}</span>` : '';
}

document.addEventListener('click', e => {
  const seg = e.target.closest('#mov-tipo button, #mov-genero button, #mov-talla button');
  const card = e.target.closest('.gen-card');
  if (!seg && !card) return;
  if (seg && seg.closest('#mov-tipo')) movTipo = seg.dataset.v;
  else if (seg && seg.closest('#mov-talla')) movTalla = Number(seg.dataset.v) || 0;
  else movGenero = card ? (movGenero === card.dataset.gen ? '' : card.dataset.gen) : seg.dataset.v;
  document.querySelectorAll('#mov-tipo button').forEach(b => b.classList.toggle('on', b.dataset.v === movTipo));
  document.querySelectorAll('#mov-genero button').forEach(b => b.classList.toggle('on', b.dataset.v === movGenero));
  document.querySelectorAll('#mov-talla button').forEach(b => b.classList.toggle('on', (Number(b.dataset.v) || 0) === movTalla));
  abiertas.delete('mov');
  renderMovimiento();
});
document.addEventListener('change', e => {
  if (e.target.id !== 'mov-unisex') return;
  movUnisex = e.target.checked;
  renderMovimiento();
});
document.addEventListener('input', e => {
  if (e.target.id !== 'mov-buscar') return;
  movBuscar = e.target.value;
  renderMovimiento();
});

function renderKPIs() {
  // El costo de cada venta sale de SU botella (rentabilidad.js): si un perfume
  // se compró a $350 y luego a $400, cada venta usa el que le toca. Antes las
  // botellas completas contaban costo $0 y los accesorios como decants de 1 ml.
  const ctx = ctxRent || contextoRentabilidad({ perfumes, accesorios, costosOp, ventas });
  const r = resumenGanancia(ventasFiltradas, ctx);
  // Los probadores que dejas en puntos externos no se cobran: son gasto de promoción.
  const prob = costoProbadores(puntos, ctx, periodoDesde);
  r.ganancia -= prob.total;
  r.margen = r.ingresos > 0 ? (r.ganancia / r.ingresos) * 100 : 0;
  const clientes = clientesAtendidos(ventasFiltradas);
  const ticketPromedio = clientes > 0 ? r.ingresos / clientes : 0;
  const pesos = n => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const poner = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

  poner('kpi-ingresos', pesos(r.ingresos));
  poner('kpi-ganancia', pesos(r.ganancia));
  poner('kpi-costo', pesos(r.costo + r.comisiones + prob.total));
  poner('kpi-margen', r.margen.toFixed(1) + '%');
  poner('kpi-ticket', pesos(ticketPromedio));
  poner('kpi-clientes', clientes.toLocaleString());
  poner('kpi-decants', r.decants.toLocaleString());
  poner('kpi-ml', r.ml.toLocaleString() + ' ml');

  const notas = [];
  if (r.comisiones > 0) notas.push(`Ya descuenta ${mxn(r.comisiones)} de comisiones`);
  if (prob.piezas > 0) notas.push(`${mxn(prob.total)} en ${prob.piezas} probador${prob.piezas > 1 ? 'es' : ''}`);
  if (r.sinCosto > 0) notas.push(`${r.sinCosto} venta${r.sinCosto > 1 ? 's' : ''} sin costo registrado`);
  poner('kpi-ganancia-nota', notas.join(' · '));

  const acc = r.porTipo.accesorio;
  poner('kpi-acc', pesos(acc ? acc.ingresos : 0));
  poner('kpi-acc-nota', acc ? `${acc.unidades} pza${acc.unidades > 1 ? 's' : ''} · ganancia ${mxn(acc.ganancia)}` : 'Aparte de los decants');

  const vis = sumarVisitas(visitasPorDia, periodoDesde);
  poner('kpi-visitas', Object.keys(visitasPorDia).length ? vis.personas.toLocaleString() : '—');
  poner('kpi-visitas-nota', Object.keys(visitasPorDia).length
    ? `${vis.porDia.toFixed(1)} al día · sin contarte a ti`
    : 'Empieza a contar desde que se publique este cambio');
}

function renderCharts() {
  const textColor = '#888';
  const gridColor = '#333';

  // 1. Tendencia de Ingresos
  const trendData = {};
  ventasFiltradas.forEach(v => {
    const d = new Date(v.creadoEn || 0);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!trendData[dateStr]) trendData[dateStr] = 0;
    trendData[dateStr] += (+v.precio || 0) * (+v.cantidad || 1);
  });
  
  const sortedDates = Object.keys(trendData).sort();
  const trendLabels = sortedDates.map(d => {
    const p = d.split('-');
    return `${p[2]}/${p[1]}`;
  });
  const trendValues = sortedDates.map(d => trendData[d]);

  const ctxTendencia = document.getElementById('chartTendencia');
  if (ctxTendencia) {
    if (chartTendenciaObj) chartTendenciaObj.destroy();
    chartTendenciaObj = new Chart(ctxTendencia, {
      type: 'line',
      data: {
        labels: trendLabels,
        datasets: [{
          label: 'Ingresos ($)',
          data: trendValues,
          borderColor: '#C9A84C',
          backgroundColor: 'rgba(201, 168, 76, 0.2)',
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: '#C9A84C'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { ticks: { color: textColor }, grid: { color: gridColor } },
          x: { ticks: { color: textColor, maxTicksLimit: 10 }, grid: { display: false } }
        }
      }
    });
  }

  // 2. Canales de Venta
  const canalesCount = { 'online': 0, 'mercado': 0, 'otro': 0, 'consignacion': 0 };
  ventasFiltradas.forEach(v => {
    const c = v.canal || 'online';
    if (canalesCount[c] !== undefined) canalesCount[c] += (+v.precio || 0) * (+v.cantidad || 1);
  });

  const ctxCanales = document.getElementById('chartCanales');
  if (ctxCanales) {
    if (chartCanalesObj) chartCanalesObj.destroy();
    chartCanalesObj = new Chart(ctxCanales, {
      type: 'doughnut',
      data: {
        labels: ['Online / WA', 'Sobre Ruedas', 'Otro', 'Punto externo'],
        datasets: [{
          data: [canalesCount['online'], canalesCount['mercado'], canalesCount['otro'], canalesCount['consignacion']],
          backgroundColor: ['#4f98a3', '#C9A84C', '#a36c4f', '#a78bfa'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { position: 'bottom', labels: { color: textColor } } }
      }
    });
  }

  // 2b. Métodos de Pago
  const metodosCount = { 'efectivo': 0, 'transferencia': 0, 'tarjeta': 0, 'otro': 0 };
  ventasFiltradas.forEach(v => {
    const m = v.metodoPago || 'efectivo';
    if (metodosCount[m] !== undefined) metodosCount[m] += (+v.precio || 0) * (+v.cantidad || 1);
  });

  const ctxMetodos = document.getElementById('chartMetodos');
  if (ctxMetodos) {
    if (chartMetodosObj) chartMetodosObj.destroy();
    chartMetodosObj = new Chart(ctxMetodos, {
      type: 'doughnut',
      data: {
        labels: ['Efectivo 💵', 'Transfer. 🏦', 'Tarjeta 💳', 'Otro'],
        datasets: [{
          data: [metodosCount['efectivo'], metodosCount['transferencia'], metodosCount['tarjeta'], metodosCount['otro']],
          backgroundColor: ['#22c55e', '#3b82f6', '#f59e0b', '#6b7280'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { position: 'bottom', labels: { color: textColor } } }
      }
    });
  }

  // 3. Distribución de Tallas
  const tallasCount = { '2':0, '3':0, '5':0, '10':0 };
  ventasFiltradas.forEach(v => {
    if (v.talla === '2' || v.talla === '3' || v.talla === '5' || v.talla === '10') {
      tallasCount[v.talla] += (+v.cantidad || 1);
    }
  });
  
  const ctxTallas = document.getElementById('chartTallas');
  if (ctxTallas) {
    if (chartTallasObj) chartTallasObj.destroy();
    chartTallasObj = new Chart(ctxTallas, {
      type: 'doughnut',
      data: {
        labels: ['2ml', '3ml', '5ml', '10ml'],
        datasets: [{
          data: [tallasCount['2'], tallasCount['3'], tallasCount['5'], tallasCount['10']],
          backgroundColor: ['#a36c4f', '#7a4fa3', '#4f98a3', '#C9A84C'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { position: 'bottom', labels: { color: textColor } } }
      }
    });
  }

  // 4. Marcas Rentables (Ingresos por Marca)
  const marcasData = {};
  ventasFiltradas.forEach(v => {
    const m = v.perfumeMarca || 'Desconocida';
    if (!marcasData[m]) marcasData[m] = 0;
    marcasData[m] += (+v.precio || 0) * (+v.cantidad || 1);
  });
  const topMarcas = Object.entries(marcasData).sort((a,b) => b[1] - a[1]).slice(0, 5);

  const ctxMarcas = document.getElementById('chartMarcas');
  if (ctxMarcas) {
    if (chartMarcasObj) chartMarcasObj.destroy();
    chartMarcasObj = new Chart(ctxMarcas, {
      type: 'bar',
      data: {
        labels: topMarcas.map(x => x[0].substring(0, 10)),
        datasets: [{
          label: 'Ingresos ($)',
          data: topMarcas.map(x => x[1]),
          backgroundColor: '#C9A84C',
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: {
          y: { ticks: { color: textColor }, grid: { color: gridColor } },
          x: { ticks: { color: textColor }, grid: { display: false } }
        }
      }
    });
  }

  // Top Perfumes -> We don't have the canvas for it anymore, we'll skip it or re-add it. Wait, I didn't add it to HTML.
  // Actually, I removed chartTop from HTML and replaced it with Canales, Tallas, Marcas. That's fine! 
}

function renderTopClientes() {
  const cData = {};
  ventasFiltradas.forEach(v => {
    // Los clientes de Sobre Ruedas son de paso: se registran como "Cliente 8",
    // "Cliente 12"… y esa numeración se reinicia cada jornada. Agruparlos por
    // nombre fusionaba a personas distintas en un "mejor cliente" inexistente.
    if (esClienteTemporal(v)) return;
    // Las ventas de puntos externos llevan el nombre del lugar, no de una persona.
    if (v.canal === 'consignacion') return;

    const key = claveCliente(v);
    if (!key) return;

    if (!cData[key]) cData[key] = { nombre: (v.cliente || '').trim(), count: 0, ingresos: 0, items: [] };
    const cant = +v.cantidad || 1;
    cData[key].count += cant;
    cData[key].ingresos += (+v.precio || 0) * cant;
    let itemName = v.perfumeNombre || '';
    if (itemName) {
      if (v.talla) itemName += ` ${v.talla}${v.talla.includes('ml') || v.talla === 'Completo' || v.talla === 'Resto' || v.talla === 'Otro' ? '' : 'ml'}`;
      if (+v.cantidad > 1) itemName += ` (x${v.cantidad})`;
      cData[key].items.push(itemName);
    }
  });

  const top = Object.entries(cData)
    .sort((a,b) => b[1].ingresos - a[1].ingresos)
    .slice(0, 5);

  const container = document.getElementById('top-clientes-list');
  if (!container) return;
  
  if (top.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-faint)">Sin clientes registrados en este periodo</div>';
    return;
  }

  container.innerHTML = top.map((x, i) => {
    // Unique list of up to 5 items to show
    const uniqueItems = [...new Set(x[1].items)];
    const itemsStr = uniqueItems.slice(0, 4).join(', ') + (uniqueItems.length > 4 ? ', ...' : '');

    return `
    <div class="list-item">
      <div>
        <div class="list-item-title">#${i+1} ${x[1].nombre}</div>
        <div class="list-item-sub" style="margin-bottom:2px;">${x[1].count} artículo${x[1].count > 1 ? 's' : ''}</div>
        ${itemsStr ? `<div style="font-size:10px; color:var(--text-faint); max-width: 250px; white-space: normal;">🛒 ${itemsStr}</div>` : ''}
      </div>
      <div style="color:#C9A84C; font-weight:600">${x[1].ingresos.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</div>
    </div>
  `}).join('');
}

function renderAlertasInventario() {
  const container = document.getElementById('alertas-inventario-list');
  if (!container) return;
  
  // Lo dejado en puntos externos ya salió de la botella aunque no se haya vendido.
  _finishRenderAlertas(piezasFueraDeBotella(puntos), container);
}

function _finishRenderAlertas(consignados, container) {
  const alerts = [];
  const mermaDe = calculadoraMerma(consignados);
  perfumes.forEach(p => {
    if (p.archivado) return; // Skip archived, but show hidden (activo===false) since they still need restock
    const consumo = consumoDePerfume(p, ventas, consignados);
    const totalCap = consumo.capacidad;
    const sold = Math.round(consumo.usado);
    // Con la merma: lo que en realidad ya se fue de la botella en uso.
    const st = estadoStockAuto(p, ventas, consignados, { merma: mermaDe(p).merma });
    const pct = st.capacidad > 0 ? Math.max(consumo.pct, (1 - st.restanteEstimado / st.capacidad) * 100) : consumo.pct;
    
    if (pct >= 85 || p.estadoStock === 'por_acabarse' || p.estadoStock === 'agotado') {
      let sortVal = pct;
      if (p.estadoStock === 'agotado') sortVal = Math.max(100, pct);
      else if (p.estadoStock === 'por_acabarse') sortVal = Math.max(85, pct);
      alerts.push({ p, pct: sortVal, realPct: pct, sold, totalCap, estado: p.estadoStock });
    }
  });
  
  alerts.sort((a,b) => b.pct - a.pct);
  
  if (alerts.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-faint)"><i class="bi bi-check-circle" style="color:#22c55e;font-size:24px"></i><br>Todo en orden</div>';
    return;
  }
  
  container.innerHTML = alerts.map(x => {
    let isAgotado = x.pct >= 100 || x.estado === 'agotado';
    let isWarning = !isAgotado && (x.pct >= 85 || x.estado === 'por_acabarse');
    
    let text = isAgotado ? 'Agotado' : (x.estado === 'por_acabarse' && x.realPct < 85 ? 'Manual' : x.realPct.toFixed(0) + '%');
    
    let badgeClass = isAgotado ? 'badge-loss' : 'badge-profit';
    let badgeStyle = isAgotado ? '' : 'background:rgba(217,119,6,0.15); color:#d97706';
    
    let soldText = x.totalCap > 0 ? `${x.sold}ml de ${x.totalCap}ml vendidos` : `${x.sold}ml vendidos`;
    
    return `
    <div class="list-item" style="cursor:pointer" onclick="window.location.href='perfumes.html'">
      <div>
        <div class="list-item-title">${x.p.nombre}</div>
        <div class="list-item-sub">${soldText}</div>
      </div>
      <div style="text-align:right">
        <span class="badge ${badgeClass}" style="${badgeStyle}">
          ${text}
        </span>
      </div>
    </div>
  `;}).join('');
}

window.currentPageStats = 1;
const pageSizeStats = 20;

window.renderTable = () => renderProfitability();

function renderProfitability() {
  // Lo que sigue en puntos externos ya salió de la botella (alertas y tabla igual).
  const fueraDeBotella = piezasFueraDeBotella(puntos);
  const mermaDe = calculadoraMerma(fueraDeBotella);
  const tbody = document.getElementById('profit-tbody');
  const q = (document.getElementById('f-search')?.value || '').toLowerCase();
  const vista = document.getElementById('f-vista')?.value || 'stock';

  let results = [];
  
  perfumes.forEach(p => {
    if (q && !p.nombre.toLowerCase().includes(q) && !(p.marca||'').toLowerCase().includes(q)) return;
    // Lo agotado y lo archivado ya no se puede vender: no estorba por defecto.
    const agotado = p.estadoStock === 'agotado' || p.activo === false || p.archivado === true;
    if (vista === 'stock' && agotado) return;
    if (vista === 'agotados' && !agotado) return;
    
    const lotes = p.lotes && p.lotes.length > 0 ? p.lotes : [];
    if (lotes.length === 0 && p.costoBotella && p.tamanoBotella) {
      lotes.push({ id: 'lote-1', fecha: p.creadoEn || Date.now(), costo: +p.costoBotella, tamano: +p.tamanoBotella });
    }
    if (lotes.length === 0) return; 
    
    const hist = ventas.filter(v => 
      (v.perfumeId === p.id || (!v.perfumeId && (v.perfumeNombre||'').trim().toLowerCase() === p.nombre.trim().toLowerCase())) 
      && v.estado !== 'cancelada'
    );
    
    ventas.forEach(v => {
      if (v.estado === 'cancelada') return;
      if (v.paqueteItems && Array.isArray(v.paqueteItems)) {
        const subItem = v.paqueteItems.find(i => i.id === p.id);
        if (subItem) {
          let ml = 0;
          if (v.talla.startsWith('Paquete ')) ml = parseInt(v.talla.replace('Paquete ', ''));
          else ml = parseInt(v.talla);
          
          if (!isNaN(ml) && ml > 0) {
            const vClone = { ...v, talla: String(ml), loteId: subItem.loteId || 'lote-1' };
            vClone.precio = (+v.precio || 0) / v.paqueteItems.length;
            hist.push(vClone);
          }
        }
      }
    });
    
    // Cada botella con su costo; el renglón del perfume suma todas (antes
    // mostraba solo la activa y no cuadraba con las de abajo).
    const rent = rentabilidadPorBotella({ ...p, lotes }, hist, costosOp, fueraDeBotella);
    // Merma: en la botella en uso (y las que siguen), cuánto se ha ido de verdad.
    const { merma, propia } = mermaDe(p);
    const desdeIdx = rent.enUso ? rent.enUso.idx : rent.botellas.length - 1;
    const conMerma = b => {
      if (!merma || b.idx < desdeIdx || b.restoVendido) return '';
      const l = lotes.find(x => x.id === b.id);
      const est = usadoConMerma({ usado: b.usado, tamano: b.tamano, ajustada: !!(l && parseFloat(l.mlAjuste)) }, merma);
      return est - b.usado >= 1
        ? ` · ≈${Math.round(est)} con ${pctMerma(merma)} de merma${propia ? '' : ' (tu promedio)'}`
        : '';
    };
    const loteResults = rent.botellas.map(b => ({
      id: b.id,
      nombre: `Botella #${b.idx + 1} (${new Date(b.fecha).toLocaleDateString('es-MX')})`,
      progresoTexto: `${Math.round(b.usado)} / ${b.tamano}ml${conMerma(b)}`,
      mlFuera: b.mlFuera,
      progresoPorcentaje: b.progreso,
      costoInversionReal: b.costoReal,
      ingresoReal: b.ingreso,
      gananciaReal: b.gananciaReal,
      gananciaNetaFinal: b.proyeccion,
      tamanoBotella: b.tamano,
      mlVendidosVentas: b.mlVentas + b.mlFuera,
      restoVendido: b.restoVendido,
      enUso: rent.enUso && rent.enUso.id === b.id && rent.botellas.length > 1,
      sinCerrar: b.sinCerrar
    }));
    const enUso = rent.enUso;

    results.push({
      pid: p.id,
      nombre: p.nombre,
      marca: p.marca || '',
      agotado,
      progreso: enUso ? enUso.progreso : 0,
      progresoTexto: enUso ? `${rent.botellas.length > 1 ? 'Activa: ' : ''}${Math.round(enUso.usado)} / ${enUso.tamano}ml${conMerma(enUso)}` : '',
      sumGanancia: rent.total.gananciaReal,
      sumIngreso: rent.total.ingreso,
      sumCostoBotella: rent.total.costoReal,
      sumCostoInsumos: rent.total.proyeccion,
      lotes: loteResults
    });
  });
  
  // -- Lógica para Perfumes Eliminados / Huérfanos --
  const activePerfumeIds = new Set(perfumes.map(p => p.id));
  let orphans = {};
  
  ventasFiltradas.forEach(v => {
    if (v.paqueteItems && Array.isArray(v.paqueteItems)) {
      v.paqueteItems.forEach(subItem => {
        if (!activePerfumeIds.has(subItem.id)) {
          const name = subItem.nombre || v.perfumeNombre || 'Desconocido';
          if (!orphans[name]) orphans[name] = 0;
          orphans[name] += ((+v.precio || 0) / v.paqueteItems.length) * (+v.cantidad || 1);
        }
      });
    } else {
      if (['2','3','5','10','30'].includes(v.talla) && !activePerfumeIds.has(v.perfumeId)) {
        const name = v.perfumeNombre || 'Desconocido';
        if (!orphans[name]) orphans[name] = 0;
        orphans[name] += (+v.precio || 0) * (+v.cantidad || 1);
      }
    }
  });

  for (const [nombre, ingreso] of Object.entries(orphans)) {
    if (vista === 'todos' && ingreso > 0.5) {
      results.push({
        pid: 'eliminado-' + nombre.replace(/\s+/g, '-'),
        nombre: '🗑️ ' + nombre,
        marca: 'Perfume Eliminado',
        sumGanancia: ingreso,
        sumIngreso: ingreso,
        sumCostoBotella: 0,
        sumCostoInsumos: ingreso,
        lotes: [{
          id: 'lote-eliminados',
          nombre: 'Historial',
          progresoTexto: '---',
          progresoPorcentaje: 0,
          costoInversionReal: 0,
          ingresoReal: ingreso,
          gananciaReal: ingreso,
          gananciaNetaFinal: ingreso
        }]
      });
    }
  }
  
  const sortVal = document.getElementById('f-sort')?.value || 'margin-desc';
  results.sort((a,b) => {
    if (sortVal === 'margin-desc') return b.sumGanancia - a.sumGanancia;
    if (sortVal === 'margin-asc') return a.sumGanancia - b.sumGanancia;
    if (sortVal === 'revenue-desc') return b.sumIngreso - a.sumIngreso;
    if (sortVal === 'progress-desc') return (b.progreso || 0) - (a.progreso || 0);
    return b.sumGanancia - a.sumGanancia;
  });
  
  const totalItems = results.length;
  const totalPages = Math.ceil(totalItems / pageSizeStats) || 1;
  if(window.currentPageStats > totalPages) window.currentPageStats = totalPages;
  const start = (window.currentPageStats - 1) * pageSizeStats;
  const end = Math.min(start + pageSizeStats, totalItems);
  const paginated = results.slice(start, end);
  
  const pInfo = document.getElementById('pagination-info');
  if (pInfo) pInfo.textContent = totalItems === 0 ? 'Mostrando 0 - 0 de 0' : `Mostrando ${start+1} - ${end} de ${totalItems}`;
  
  if (totalItems === 0) {
    const msg = vista === 'stock' ? 'No hay botellas en stock con costo registrado.' : 'No hay resultados.';
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-faint)">${msg}</td></tr>`;
    renderStatsPagination(0, 1);
    return;
  }
  
  tbody.innerHTML = paginated.map(r => {
    const isProfit = r.sumGanancia >= 0;
    const hasLotes = r.lotes.length > 0;
    
    let html = `
      <tr data-fila="perfume" style="cursor:${hasLotes?'pointer':'default'}" onclick="window.toggleLotes('${r.pid}')">
        <td>
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            ${hasLotes ? `<i class="bi bi-chevron-right" id="icon-${r.pid}" style="transition:0.2s"></i>` : ''}
            <span style="min-width:0">
              <strong>${r.nombre}</strong>${r.agotado ? '<span class="tag-agotado">AGOTADO</span>' : ''}
              <span style="display:block;font-size:11px;color:var(--text-faint)">${r.marca}${r.lotes.length > 1 ? ` · ${r.lotes.length} botellas` : ''}</span>
            </span>
          </div>
        </td>
        <td data-label="Usado">
          ${r.progresoTexto ? `<span style="font-size:12px;color:var(--text-muted)">${r.progresoTexto} · ${r.progreso}%
            <span class="prog-mini"><span style="width:${r.progreso}%;${r.progreso >= 90 ? 'background:#ef4444' : ''}"></span></span></span>` : '—'}
        </td>
        <td class="text-right" data-label="Invertido">${r.sumCostoBotella.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</td>
        <td class="text-right" data-label="Vendido" style="color:var(--text-faint)">${r.sumIngreso.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</td>
        <td class="text-right" data-label="Ganancia">
          <span class="${isProfit ? 'badge-profit' : 'badge-loss'}">
            ${r.sumGanancia.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}
          </span>
        </td>
        <td class="text-right" data-label="Al terminarla" style="color:var(--text-faint)">
          ${r.sumCostoInsumos.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}
        </td>
      </tr>
    `;
    
    if (hasLotes) {
      r.lotes.forEach(l => {
        const isLProfit = l.gananciaReal >= 0;
        const colorProgreso = l.progresoPorcentaje >= 100 ? '#ef4444' : 'var(--accent)';
        html += `
          <tr data-fila="lote" class="lotes-row-${r.pid}" style="display:none; background:var(--bg-card2)">
            <td style="padding-left:35px; border-left:3px solid var(--accent)">↳ ${l.nombre}${l.enUso ? ' <span style="font-size:10.5px;color:var(--accent)">· activa</span>' : ''}${l.sinCerrar ? ' <span class="sin-cerrar" title="Ya compraste otra después y esta no llegó al 100%. Si ya se acabó, toca Ajustar y pon 0 ml.">· ¿ya se acabó? Ajústala</span>' : ''}</td>
            <td>
              <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;display:flex;align-items:center;gap:8px;">
                <span>${l.progresoTexto}${l.mlFuera ? ` <span style="color:var(--accent)" title="Dejados en puntos externos (exhibición y probadores), aún sin vender">· ${Math.round(l.mlFuera)} ml en puntos</span>` : ''}</span>
                ${!l.restoVendido ? `<button onclick="event.stopPropagation(); window.abrirModalAjuste('${r.pid}', '${l.id}', ${l.tamanoBotella}, ${l.mlVendidosVentas})" style="background:rgba(201,168,76,0.15);border:1px solid rgba(201,168,76,0.4);color:var(--accent);border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;display:inline-flex;align-items:center;gap:4px;"><i class='bi bi-pencil-fill'></i> Ajustar</button>` : ''}
              </div>
              <div style="height:4px;background:rgba(255,255,255,0.1);border-radius:2px;width:100%;max-width:120px;overflow:hidden">
                <div style="height:100%;width:${l.progresoPorcentaje}%;background:${colorProgreso}"></div>
              </div>
            </td>
            <td class="text-right">${l.costoInversionReal.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</td>
            <td class="text-right" style="color:var(--text-faint)">${l.ingresoReal.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</td>
            <td class="text-right">
              <span class="${isLProfit ? 'badge-profit' : 'badge-loss'}" style="font-size:11px">
                ${l.gananciaReal.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}
              </span>
            </td>
            <td class="text-right" style="color:var(--text-faint)">${l.gananciaNetaFinal.toLocaleString('es-MX',{style:'currency',currency:'MXN'})}</td>
          </tr>
        `;
      });
    }
    
    return html;
  }).join('');
  
  renderStatsPagination(totalItems, totalPages);
}

window.toggleLotes = (pid) => {
  const rows = document.querySelectorAll(`.lotes-row-${pid}`);
  const icon = document.getElementById(`icon-${pid}`);
  let isHidden = true;
  rows.forEach(r => {
    if (r.style.display === 'none') {
      r.style.display = '';  // que decida el CSS: fila en escritorio, bloque en móvil
      isHidden = false;
    } else {
      r.style.display = 'none';
    }
  });
  if (icon) icon.style.transform = isHidden ? 'rotate(90deg)' : 'rotate(0deg)';
};

function renderStatsPagination(totalItems, totalPages) {
  const container = document.getElementById('pagination-controls');
  if (!container) return;
  if (totalPages <= 1) { container.innerHTML = ''; return; }
  
  let html = '';
  html += `<button class="btn btn-outline btn-sm" ${window.currentPageStats===1?'disabled':''} onclick="window.currentPageStats--; window.renderTable()">Anterior</button>`;
  html += `<span style="font-size:13px; padding:0 10px; line-height:30px;">Página ${window.currentPageStats} de ${totalPages}</span>`;
  html += `<button class="btn btn-outline btn-sm" ${window.currentPageStats===totalPages?'disabled':''} onclick="window.currentPageStats++; window.renderTable()">Siguiente</button>`;
  
  container.innerHTML = html;
}

// ==========================================
// CRUD: Ajuste Manual de Líquido
// ==========================================
let ajusteActual = null;

window.abrirModalAjuste = (pid, lid, tamano, mlVendidos) => {
  ajusteActual = { pid, lid, tamano, mlVendidos };
  
  const m = document.getElementById('modal-ajuste');
  if (!m) return;
  
  document.getElementById('ajuste-capacidad').textContent = tamano + ' ml';
  document.getElementById('ajuste-vendido').textContent = mlVendidos + ' ml';
  
  // Buscar si ya tiene un ajuste guardado
  const p = perfumes.find(x => x.id === pid);
  let mlAjuste = 0;
  if (p && p.lotes) {
    const l = p.lotes.find(x => x.id === lid);
    if (l && l.mlAjuste) mlAjuste = parseFloat(l.mlAjuste) || 0;
  }
  
  const restanteCalculado = tamano - mlVendidos - mlAjuste;
  document.getElementById('ajuste-calculado').textContent = Math.max(0, restanteCalculado) + ' ml';
  
  const inReal = document.getElementById('ajuste-real-ml');
  inReal.value = Math.max(0, restanteCalculado);
  
  const preview = document.getElementById('ajuste-preview');
  preview.innerHTML = '';
  
  inReal.oninput = () => {
    const val = parseFloat(inReal.value);
    if (isNaN(val) || val < 0 || val > tamano) {
      preview.innerHTML = '<span style="color:#ef4444">Valor inválido</span>';
      return;
    }
    const consumidoTotal = tamano - val;
    const nuevoAjuste = consumidoTotal - mlVendidos;
    
    if (nuevoAjuste > 0) {
      preview.innerHTML = `Se registrará una merma/pérdida de <strong>${nuevoAjuste} ml</strong>.`;
    } else if (nuevoAjuste < 0) {
      preview.innerHTML = `Se recuperarán <strong>${Math.abs(nuevoAjuste)} ml</strong> al inventario.`;
    } else {
      preview.innerHTML = 'Sin cambios.';
    }
  };
  
  m.classList.add('open');
};

// ── Revisar botellas ─────────────────────────────────────────────────────
// Ventas que quedaron en una botella que ya no usabas (la nueva se registró
// tarde) y estados (agotado / por acabarse) que no cuadran con lo que queda.
// Todo con lo que ya está cargado: no gasta lecturas.
let revision = null;
const ETIQUETA_ESTADO = { normal: 'Disponible', por_acabarse: 'Por acabarse', agotado: 'Agotado' };
const escR = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fechaR = ms => new Date(ms).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const nombreBotella = (p, id) => {
  const i = (p.lotes || []).findIndex(l => l.id === id);
  return i >= 0 ? `Botella #${i + 1}` : 'otra botella';
};
const fechaLote = (p, id) => {
  const l = (p.lotes || []).find(x => x.id === id);
  const f = l && l.fecha;
  if (typeof f === 'number') return f;
  const [a, m, d] = String(f || '').split('-').map(Number);
  return a ? new Date(a, m - 1, d).getTime() : 0;
};

window.revisarBotellas = () => {
  const consignados = piezasFueraDeBotella(puntos);
  const hallazgos = [];
  let revisados = 0;
  perfumes.forEach(p => {
    if (p.archivado === true) return;
    const a = analizarBotellas(p, ventas);
    if (!a) return;
    revisados++;
    if (hayHallazgos(a)) hallazgos.push({ p, a });
  });
  // Los estados se calculan como quedarían ya corregidos (ventas en su botella y botella en uso).
  const { ventas: corregidas } = aplicarMovimientos(ventas, hallazgos.flatMap(x => x.a.movimientos));
  const activaDe = new Map(hallazgos.filter(x => x.a.activa).map(x => [x.p.id, x.a.activa.a]));
  const mermaDe = calculadoraMerma(consignados);
  const estados = perfumes.map(p => {
    const q = activaDe.has(p.id) ? { ...p, loteActivo: activaDe.get(p.id) } : p;
    return { p, d: estadoDesfasado(q, corregidas, consignados, { merma: mermaDe(p).merma }) };
  }).filter(x => x.d);
  revision = { hallazgos, estados };

  const cuerpo = document.getElementById('revision-cuerpo');
  const btn = document.getElementById('btn-aplicar-revision');
  const corregibles = hallazgos.filter(x => x.a.movimientos.length || x.a.fechas.length || x.a.activa);
  const resumen = `<p class="rev-resumen">Revisé <b>${revisados}</b> perfumes con botella registrada y todas sus ventas, una por una y en orden de fecha.</p>`;
  if (!hallazgos.length && !estados.length) {
    cuerpo.innerHTML = resumen + `<div class="rev-ok"><i class="bi bi-check-circle"></i>Todo cuadra: cada venta está en la botella que tenías ese día, ninguna botella se pasa de sus ml y los estados coinciden con lo que queda.</div>`;
    btn.hidden = true;
  } else {
    btn.hidden = !corregibles.length && !estados.length;
    let html = resumen;
    if (hallazgos.length) {
      html += `<div class="rev-titulo"><i class="bi bi-calendar2-range"></i> Ventas y botellas que no cuadran por fecha o por ml</div>
        <p class="rev-ayuda">Cada venta debe salir de la botella que tenías ese día, y una botella no da más de sus ml. Los "Resto de botella" no se mueven.</p>`;
      html += hallazgos.map(({ p, a }) => tarjetaRevision(p, a)).join('');
    }
    if (estados.length) {
      html += `<div class="rev-titulo"><i class="bi bi-droplet-half"></i> Estado que no cuadra con lo que queda</div>
        <p class="rev-ayuda">Lo que dice la tabla de botellas (ventas, paquetes, puntos externos y tus ajustes de líquido), ya con lo de arriba corregido. Los que se volverían a ofrecer vienen sin marcar: si faltan ventas por registrar, la cuenta da de más.</p>`;
      html += estados.map(({ p, d }) => {
        const baja = esBajada(d.actual, d.sugerido);
        return `<label class="rev-item"><input type="checkbox" data-estado="${escR(p.id)}" ${baja ? '' : 'checked'}>
          <div><b>${escR(p.nombre)}</b><small>${escR(p.marca || '')}</small>
            <div class="rev-txt">Marcado <span class="rev-pill ${d.actual}">${ETIQUETA_ESTADO[d.actual] || d.actual}</span> → <span class="rev-pill ${d.sugerido}">${ETIQUETA_ESTADO[d.sugerido]}</span>.
              A la botella en uso${d.capacidad > 0 ? ' y las que siguen' : ''} les quedan unos <b>${Math.round(d.restante)}</b> de ${Math.round(d.capacidad)} ml (con tu merma).</div>
            ${baja ? '<div class="rev-ojo"><i class="bi bi-exclamation-triangle"></i> Márcalo solo si de verdad te queda: volverá a salir disponible en la tienda.</div>' : ''}
          </div></label>`;
      }).join('');
    }
    cuerpo.innerHTML = html;
  }
  document.getElementById('modal-revision').classList.add('open');
};

const MOTIVO = {
  fecha: 'tenían fecha de antes de comprar esa botella',
  vieja: 'ya usabas una botella más nueva',
  capacidad: 'la botella ya no daba más (se pasaba de sus ml o ya le vendiste el Resto)',
};
const rangoR = fs => {
  const a = Math.min(...fs), b = Math.max(...fs);
  return fechaR(a) === fechaR(b) ? `del ${fechaR(a)}` : `del ${fechaR(a)} al ${fechaR(b)}`;
};

/** Un perfume: su línea de tiempo por botella y lo que cambiaría. */
function tarjetaRevision(p, a) {
  const nombre = id => nombreBotella(p, id);
  const filas = a.botellas.map(b => {
    const cambia = Math.round(b.antes) !== Math.round(b.despues);
    const ml = cambia ? `${Math.round(b.antes)} → <b>${Math.round(b.despues)}</b>` : `<b>${Math.round(b.despues)}</b>`;
    const marca = b.pasada ? '<span class="rev-pill agotado">Se pasa</span>' : b.cerrada ? '<span class="rev-pill normal">Cerrada con Resto</span>' : '';
    const uso = b.primera ? `${fechaR(b.primera)} – ${fechaR(b.ultima)}` : 'sin ventas';
    return `<div class="rev-tl-fila${b.id === (a.activa ? a.activa.a : p.loteActivo) ? ' activa' : ''}">
      <span><b>#${b.n}</b> · comprada ${fechaR(b.fecha)} · ${Math.round(b.tamano)} ml</span>
      <span>${ml} ml vendidos ${marca}</span>
      <span class="rev-tl-uso">${uso}</span></div>`;
  }).join('');
  const cambios = [];
  const grupos = new Map();
  a.movimientos.forEach(m => {
    const k = `${m.motivo}|${m.de}|${m.a}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(m);
  });
  grupos.forEach(ms => {
    const m = ms[0];
    const ml = ms.reduce((t, x) => t + x.ml, 0);
    cambios.push(`<li><b>${ms.length} ${ms.length === 1 ? 'venta' : 'ventas'}</b> (${Math.round(ml)} ml) ${rangoR(ms.map(x => x.fecha))} pasan de la ${escR(nombre(m.de))} a la <b>${escR(nombre(m.a))}</b>: ${MOTIVO[m.motivo]}.</li>`);
  });
  a.fechas.forEach(f => cambios.push(`<li>La <b>${escR(nombre(f.loteId))}</b> cambia su fecha del ${fechaR(f.de)} al <b>${fechaR(f.a)}</b>: ese día empezó a venderse.</li>`));
  if (a.activa) cambios.push(`<li>La botella en uso pasa a ser la <b>${escR(nombre(a.activa.a))}</b> (lo último que vendiste salió de ella).</li>`);
  const avisos = a.avisos.map(x => `<div class="rev-ojo"><i class="bi bi-exclamation-triangle"></i> Vendiste unos <b>${Math.round(x.ml)} ml</b> más de lo que tenían tus botellas (${rangoR([x.desde, x.hasta])}). ¿Te falta registrar una botella o hay ventas de más?</div>`).join('');
  const corrige = cambios.length > 0;
  return `<label class="rev-item${corrige ? '' : ' solo-aviso'}">${corrige ? `<input type="checkbox" data-mover="${escR(p.id)}" checked>` : '<i class="bi bi-info-circle rev-info"></i>'}
    <div><b>${escR(p.nombre)}</b><small>${escR(p.marca || '')}</small>
      <div class="rev-tl">${filas}</div>
      ${corrige ? `<ul class="rev-cambios">${cambios.join('')}</ul>` : ''}
      ${avisos}
    </div></label>`;
}

window.cerrarRevision = () => document.getElementById('modal-revision').classList.remove('open');

window.aplicarRevision = async () => {
  if (!revision) return;
  const marcados = attr => new Set([...document.querySelectorAll(`#revision-cuerpo input[${attr}]:checked`)].map(i => i.getAttribute(attr)));
  const pidsMover = marcados('data-mover');
  const pidsEstado = marcados('data-estado');
  if (!pidsMover.size && !pidsEstado.size) { toast('No marcaste nada para corregir', 'info'); return; }

  const btn = document.getElementById('btn-aplicar-revision');
  const antes = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Guardando…';
  try {
    const elegidos = revision.hallazgos.filter(x => pidsMover.has(x.p.id));
    // 1) Ventas a su botella (de 400 en 400: el límite de Firestore es 500 por lote).
    const movs = elegidos.flatMap(x => x.a.movimientos);
    const { ventas: corregidas, cambios } = aplicarMovimientos(ventas, movs);
    const entradas = [...cambios];
    for (let i = 0; i < entradas.length; i += 400) {
      const lote = writeBatch(db);
      entradas.slice(i, i + 400).forEach(([id, datos]) => lote.update(doc(db, 'ventas', id), datos));
      await lote.commit();
    }
    // En memoria (las filtradas comparten los mismos objetos).
    corregidas.forEach((v, i) => { if (v !== ventas[i]) Object.assign(ventas[i], v); });

    // 1b) Fechas de botella y botella en uso.
    let botellasCambiadas = 0;
    for (const { p, a } of elegidos) {
      const datos = {};
      if (a.fechas.length) datos.lotes = lotesConFechas(p.lotes, a.fechas);
      if (a.activa) datos.loteActivo = a.activa.a;
      if (!Object.keys(datos).length) continue;
      await updateDoc(doc(db, 'perfumes', p.id), datos);
      Object.assign(p, datos);
      botellasCambiadas++;
    }

    // 2) Estados palomeados, con la cuenta ya corregida.
    const consignados = piezasFueraDeBotella(puntos);
    let estadosCambiados = 0;
    const mermaDe = calculadoraMerma(consignados);
    for (const pid of pidsEstado) {
      const p = perfumes.find(x => x.id === pid);
      const d = p && estadoDesfasado(p, ventas, consignados, { merma: mermaDe(p).merma });
      if (!d) continue;
      await updateDoc(doc(db, 'perfumes', pid), { estadoStock: d.sugerido });
      p.estadoStock = d.sugerido;
      estadosCambiados++;
    }

    window.cerrarRevision();
    const partes = [];
    if (cambios.size) partes.push(`${movs.length} ${movs.length === 1 ? 'venta pasada' : 'ventas pasadas'} a su botella`);
    if (botellasCambiadas) partes.push(`${botellasCambiadas} ${botellasCambiadas === 1 ? 'perfume' : 'perfumes'} con fecha o botella en uso al día`);
    if (estadosCambiados) partes.push(`${estadosCambiados} ${estadosCambiados === 1 ? 'estado corregido' : 'estados corregidos'}`);
    toast(partes.length ? `Listo: ${partes.join(' y ')}.` : 'No había nada que cambiar.', 'success', 5000);
    window.renderTable();
    if (typeof renderAlertasInventario === 'function') renderAlertasInventario();
  } catch (e) {
    console.error(e);
    toast('No se pudo guardar todo: ' + e.message + '. Vuelve a abrir "Revisar botellas" para ver lo que falta.', 'error', 7000);
  } finally {
    btn.disabled = false;
    btn.innerHTML = antes;
  }
};

window.guardarAjusteLiquido = async () => {
  if (!ajusteActual) return;
  
  const inReal = document.getElementById('ajuste-real-ml');
  const val = parseFloat(inReal.value);
  if (isNaN(val) || val < 0 || val > ajusteActual.tamano) {
    alert("Por favor ingresa un nivel de mililitros válido (entre 0 y la capacidad de la botella).");
    return;
  }
  
  const consumidoTotal = ajusteActual.tamano - val;
  const nuevoAjuste = consumidoTotal - ajusteActual.mlVendidos;
  
  const btn = document.getElementById('btn-guardar-ajuste');
  const oldText = btn.innerHTML;
  btn.innerHTML = 'Guardando...';
  btn.disabled = true;
  
  try {
    const pRef = doc(db, 'perfumes', ajusteActual.pid);
    const pSnap = await getDoc(pRef);
    if (!pSnap.exists()) throw new Error("Perfume no encontrado");
    
    const pData = pSnap.data();
    const lotes = pData.lotes || [];
    const loteIndex = lotes.findIndex(x => x.id === ajusteActual.lid);
    
    if (loteIndex === -1) {
      // Si no existe el array de lotes, es una botella migrada, la inicializamos
      lotes.push({
        id: 'lote-1',
        fecha: pData.creadoEn || Date.now(),
        costo: pData.costoBotella,
        tamano: pData.tamanoBotella,
        mlAjuste: nuevoAjuste
      });
    } else {
      lotes[loteIndex].mlAjuste = nuevoAjuste;
    }
    
    await updateDoc(pRef, { lotes });
    
    // Update local variable so we don't have to fetch everything again
    const localP = perfumes.find(x => x.id === ajusteActual.pid);
    if (localP) localP.lotes = lotes;
    
    // Agotado / por acabarse con la misma cuenta que la tabla de botellas
    // (estado-stock.js). Lo medido manda: también puede quitar un agotado.
    if (localP) {
      const cons = piezasFueraDeBotella(puntos);
      const { estado } = estadoStockAuto(localP, ventas, cons, { merma: calculadoraMerma(cons)(localP).merma });
      const nuevo = siguienteEstado(localP.estadoStock, estado);
      if (nuevo) {
        localP.estadoStock = nuevo;
        await updateDoc(pRef, { estadoStock: nuevo });
        const txt = { agotado: 'marcado como agotado', por_acabarse: 'marcado como por acabarse', normal: 'vuelve a estar disponible' }[nuevo];
        alert(`${localP.nombre}: ${txt}.`);
      }
    }
    
    document.getElementById('modal-ajuste').classList.remove('open');
    
    // Recalcular todo
    window.renderTable();
    if (typeof renderAlertasInventario === 'function') {
      renderAlertasInventario();
    }
    
  } catch(e) {
    console.error(e);
    alert("Hubo un error al guardar el ajuste.");
  } finally {
    btn.innerHTML = oldText;
    btn.disabled = false;
  }
};
