import { onAuthStateChanged, db, doc, getDoc, setDoc, updateDoc } from './firebase-config.js';
import { renderSidebar } from '../../admin/sidebar.js';
import { auth } from './firebase-config.js';
import { temporadaVigente, TEMPORADAS, datosTemporada, fechasSugeridas } from './temporada.js?v=3';
import { TALLAS_DECANT, disponibilidadDe, tallaEncendida, coloresDe, conTalla, conColor } from './disponibilidad.js';
import { COLORES_PRO, TALLAS_PRO } from './pro.js?v=2';
import { configDescuento } from './descuento-cantidad.js';

renderSidebar('ajustes');

function toast(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  if (!c) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = msg;
  c.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
}

document.addEventListener('DOMContentLoaded', () => {
  const keyInput = document.getElementById('gemini-key');
  const btnDelete = document.getElementById('btn-delete');
  
  const savedKey = localStorage.getItem('gemini_api_key');
  if (savedKey) {
    keyInput.value = savedKey;
    btnDelete.style.display = 'inline-flex';
    document.getElementById('btn-test').style.display = 'inline-flex';
  }
});

window.toggleView = () => {
  const input = document.getElementById('gemini-key');
  const icon = document.querySelector('#btn-toggle-view i');
  if (input.type === 'password') {
    input.type = 'text';
    icon.classList.remove('bi-eye');
    icon.classList.add('bi-eye-slash');
  } else {
    input.type = 'password';
    icon.classList.remove('bi-eye-slash');
    icon.classList.add('bi-eye');
  }
};

window.saveKey = () => {
  const input = document.getElementById('gemini-key').value.trim();
  if (!input) {
    toast('Por favor ingresa tu API Key', 'warning');
    return;
  }
  localStorage.setItem('gemini_api_key', input);
  document.getElementById('btn-delete').style.display = 'inline-flex';
  document.getElementById('btn-test').style.display = 'inline-flex';
  toast('API Key guardada de forma segura', 'success');
};

window.deleteKey = () => {
  if (confirm('¿Estás seguro de eliminar tu API Key guardada?')) {
    localStorage.removeItem('gemini_api_key');
    document.getElementById('gemini-key').value = '';
    document.getElementById('btn-delete').style.display = 'none';
    document.getElementById('btn-test').style.display = 'none';
    toast('API Key eliminada', 'info');
  }
};

window.testKey = async () => {
  const key = document.getElementById('gemini-key').value.trim();
  if (!key) { toast('Ingresa una llave primero', 'warning'); return; }
  
  const btn = document.getElementById('btn-test');
  const ogHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Probando...';
  
  try {
    const url = `https://api.openai.com/v1/chat/completions`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`
        },
        body: JSON.stringify({
            model: "gpt-4o",
            messages: [{ role: "user", content: "Di 'Hola'" }]
        })
    });
    const data = await res.json();
    
    if (data.error) {
      alert('Error de API:\\n' + data.error.message);
    } else if (data.choices && data.choices.length > 0) {
      alert('¡Conexión exitosa! La Inteligencia Artificial respondió:\\n"' + data.choices[0].message.content + '"');
    } else {
      alert('Respuesta desconocida de la API:\\n' + JSON.stringify(data));
    }
  } catch (err) {
    alert('Fallo al conectar con la API de Groq:\\n' + err.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = ogHtml;
  }
};

// ── Temporada especial (config/tienda → temporada) ──────────────────────────
const TIENDA = () => doc(db, 'config', 'tienda');
let temporadaGuardada = null;   // la de config/tienda, para no perder sus textos al cambiar de opción

function pintarEstadoTemporada(t) {
  const el = document.getElementById('temp-estado');
  if (!el) return;
  const vigente = temporadaVigente({ temporada: t });
  el.classList.toggle('on', !!vigente);
  const nombre = t ? datosTemporada(t.id).nombre : '';
  if (!t || !t.activa) el.textContent = 'Apagada: la tienda se ve como siempre.';
  else if (vigente) el.textContent = `${nombre}: se está viendo en la tienda ahora mismo.`;
  else el.textContent = `${nombre}: encendida, pero hoy está fuera de las fechas: no se ve.`;
}

/** Llena fechas y textos de la temporada del selector: los guardados si es la misma, si no los de siempre. */
function llenarTemporada(id) {
  const t = temporadaGuardada && temporadaGuardada.id === id ? temporadaGuardada : null;
  const f = fechasSugeridas(id);
  const d = datosTemporada(id);
  document.getElementById('temp-activa').checked = !!(t && t.activa);
  document.getElementById('temp-inicio').value = (t && t.inicio) || f.inicio;
  document.getElementById('temp-fin').value = (t && t.fin) || f.fin;
  document.getElementById('temp-titulo').value = (t && t.titulo) || '';
  document.getElementById('temp-texto').value = (t && t.texto) || '';
  document.getElementById('temp-titulo').placeholder = d.titulo;
  document.getElementById('temp-texto').placeholder = d.texto;
}

window.cambiarTemporadaElegida = () => llenarTemporada(document.getElementById('temp-id').value);

async function cargarTemporada() {
  const sel = document.getElementById('temp-id');
  sel.innerHTML = Object.values(TEMPORADAS).map(t => `<option value="${t.id}">${t.nombre}</option>`).join('');
  try {
    const snap = await getDoc(TIENDA());
    temporadaGuardada = snap.exists() ? snap.data().temporada || null : null;
  } catch (e) {
    console.error('No se pudo leer la temporada', e);
  }
  // Abre en la guardada si está encendida; si no, en la que toca por fecha (la de fin más cercana).
  const porFecha = Object.keys(TEMPORADAS).sort((a, b) => fechasSugeridas(a).fin.localeCompare(fechasSugeridas(b).fin))[0];
  sel.value = temporadaGuardada && temporadaGuardada.activa && TEMPORADAS[temporadaGuardada.id] ? temporadaGuardada.id : porFecha;
  llenarTemporada(sel.value);
  pintarEstadoTemporada(temporadaGuardada);
}

window.guardarTemporada = async () => {
  const id = document.getElementById('temp-id').value;
  const activa = document.getElementById('temp-activa').checked;
  const inicio = document.getElementById('temp-inicio').value;
  const fin = document.getElementById('temp-fin').value;
  const titulo = document.getElementById('temp-titulo').value.trim();
  const texto = document.getElementById('temp-texto').value.trim();
  if (!inicio || !fin) return toast('Pon la fecha de inicio y la de fin', 'error');
  if (inicio >= fin) return toast('La fecha de fin debe ser después del inicio', 'error');
  const btn = document.getElementById('btn-temp');
  btn.disabled = true;
  try {
    // Por campo (dot-notation): no se pisa disable2ml ni lo demás de config/tienda.
    // Solo hay una temporada a la vez: guardar Navidad reemplaza a Halloween.
    const t = { id, activa, inicio, fin, titulo, texto };
    const cambios = Object.fromEntries(Object.entries(t).map(([k, v]) => [`temporada.${k}`, v]));
    const snap = await getDoc(TIENDA());
    if (snap.exists()) await updateDoc(TIENDA(), cambios);
    else await setDoc(TIENDA(), { temporada: t }, { merge: true });
    temporadaGuardada = t;
    pintarEstadoTemporada(t);
    toast('Temporada guardada. Los visitantes la ven en su siguiente visita.', 'success');
  } catch (e) {
    console.error(e);
    toast('No se pudo guardar: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

// ── Disponibilidad: tamaños y colores PRO (disponibilidad.js → config/tienda) ──
// Cada apagador se guarda al tocarlo, por campo: no se pisa lo demás de config/tienda.
let disp = disponibilidadDe({});

function pintarDisponibilidad() {
  const tallas = document.getElementById('disp-tallas');
  const pro = document.getElementById('disp-pro');
  if (!tallas || !pro) return;
  tallas.innerHTML = TALLAS_DECANT.map(t => {
    const on = tallaEncendida(disp, t);
    return `<label class="disp-fila${on ? '' : ' off'}">
      <span><b>${t} ml</b><small>${on ? 'Hay' : 'Agotado'}</small></span>
      <span class="sw"><input type="checkbox" role="switch" data-disp-talla="${t}" ${on ? 'checked' : ''} aria-label="${t} ml disponible"><i></i></span>
    </label>`;
  }).join('');
  pro.innerHTML = `<div class="disp-pro-fila encabezado"><span>Color</span>${TALLAS_PRO.map(t => `<span>${t} ml</span>`).join('')}</div>`
    + COLORES_PRO.map(c => `<div class="disp-pro-fila">
      <span class="disp-color"><i style="--c:${c.hex}"></i>${c.nombre}</span>
      ${TALLAS_PRO.map(t => {
        const on = coloresDe(disp, t).some(x => x.id === c.id);
        return `<span class="sw"><input type="checkbox" role="switch" data-disp-color="${c.id}" data-disp-pro="${t}" ${on ? 'checked' : ''} aria-label="${c.nombre} en ${t} ml"><i></i></span>`;
      }).join('')}
    </div>`).join('');
}

async function cargarDisponibilidad() {
  try {
    const snap = await getDoc(TIENDA());
    disp = disponibilidadDe(snap.exists() ? snap.data() : {});
    pintarDescuento(snap.exists() ? snap.data().descuentoCantidad : null);
  } catch (e) {
    console.error('No se pudo leer la disponibilidad', e);
    pintarDescuento(null);
  }
  pintarDisponibilidad();
  volverALaSeccion();
}

/**
 * Si llegaste con #temporada o #ia desde el menú, el navegador bajó a esa
 * tarjeta antes de que se llenara la de tamaños, que está arriba y crece al
 * cargar: la empujaba hacia abajo. Se vuelve a bajar una vez, ya con todo pintado.
 */
let yaVolvio = false;
function volverALaSeccion() {
  if (yaVolvio) return;
  yaVolvio = true;
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id || id === 'disponibilidad') return;
  document.getElementById(id)?.scrollIntoView({ behavior: 'instant', block: 'start' });
}

// ── Descuento por cantidad (descuento-cantidad.js) ─────────────────
const EJEMPLO_DESC = 100;   // "3 de $100: pagan $285"

function filaDescuento(n = {}) {
  return `<div class="desc-fila">
    <span>Desde</span><input type="number" class="form-control" min="2" max="50" step="1" data-desc="piezas" value="${n.piezas || ''}" aria-label="Decants">
    <span>decants:</span><input type="number" class="form-control" min="1" max="50" step="0.5" data-desc="pct" value="${n.pct || ''}" aria-label="Por ciento">
    <span>%</span><small data-desc="ejemplo"></small></div>`;
}

function ejemplosDescuento() {
  document.querySelectorAll('.desc-fila').forEach(f => {
    const piezas = +f.querySelector('[data-desc="piezas"]').value;
    const pct = +f.querySelector('[data-desc="pct"]').value;
    const total = piezas * EJEMPLO_DESC;
    f.querySelector('[data-desc="ejemplo"]').textContent = piezas >= 2 && pct > 0
      ? `${piezas} de $${EJEMPLO_DESC}: pagan $${total - Math.round(total * pct / 100)} (no $${total})` : '';
  });
}

function pintarDescuento(guardado) {
  const conf = configDescuento(guardado);
  // Apagado se guarda con sus niveles: al volver a encender siguen ahí.
  const niveles = guardado && Array.isArray(guardado.niveles) ? configDescuento({ niveles: guardado.niveles }).niveles : conf.niveles;
  document.getElementById('desc-activo').checked = conf.activo;
  const filas = [...niveles, {}, {}, {}].slice(0, Math.max(3, niveles.length));
  document.getElementById('desc-niveles').innerHTML = filas.map(filaDescuento).join('');
  ejemplosDescuento();
}

document.addEventListener('input', e => { if (e.target.closest('.desc-fila')) ejemplosDescuento(); });

window.guardarDescuento = async () => {
  const activo = document.getElementById('desc-activo').checked;
  const crudos = [...document.querySelectorAll('.desc-fila')].map(f => ({
    piezas: +f.querySelector('[data-desc="piezas"]').value,
    pct: +f.querySelector('[data-desc="pct"]').value,
  })).filter(n => n.piezas || n.pct);
  const { niveles } = configDescuento({ niveles: crudos });
  if (niveles.length < crudos.length) { toast('Revisa los renglones: desde 2 decants y entre 1% y 50%', 'error'); return; }
  if (activo && !niveles.length) { toast('Pon al menos un nivel o apaga el descuento', 'error'); return; }
  const btn = document.getElementById('btn-desc');
  btn.disabled = true;
  try {
    await guardarEnTienda({ descuentoCantidad: { activo, niveles } });
    pintarDescuento({ activo, niveles });
    toast(activo ? 'Descuento guardado: ya sale en la tienda' : 'Descuento apagado', activo ? 'success' : 'info');
  } catch (err) {
    console.error(err);
    toast('No se pudo guardar: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
};

/** Guarda por campo; si config/tienda aún no existe, lo crea. */
async function guardarEnTienda(cambios) {
  try {
    await updateDoc(TIENDA(), cambios);
  } catch (e) {
    if (e?.code !== 'not-found') throw e;
    await setDoc(TIENDA(), cambios, { merge: true });
  }
}

document.addEventListener('change', async e => {
  const input = e.target.closest('[data-disp-talla], [data-disp-color]');
  if (!input) return;
  const on = input.checked;
  const antes = disp;
  input.disabled = true;
  try {
    if (input.dataset.dispTalla) {
      const talla = input.dataset.dispTalla;
      const { tallasApagadas, disable2ml } = conTalla(disp, talla, on);
      await guardarEnTienda({ tallasApagadas, disable2ml });
      // El 2 ml también vive en tus costos: si no, el panel lo regresaría como estaba.
      if (talla === '2') await setDoc(doc(db, 'config', 'costosOperativos'), { disable2ml }, { merge: true });
      disp = disponibilidadDe({ tallasApagadas, proApagados: Object.fromEntries(Object.entries(disp.proApagados).map(([k, s]) => [k, [...s]])) });
      toast(`${talla} ml: ${on ? 'disponible' : 'agotado en toda la tienda'}`, on ? 'success' : 'info');
    } else {
      const talla = input.dataset.dispPro;
      const color = input.dataset.dispColor;
      const lista = conColor(disp, talla, color, on);
      await guardarEnTienda({ [`proApagados.${talla}`]: lista });
      const proApagados = Object.fromEntries(Object.entries(disp.proApagados).map(([k, s]) => [k, [...s]]));
      proApagados[talla] = lista;
      disp = disponibilidadDe({ tallasApagadas: [...disp.apagadas], proApagados });
      const nombre = COLORES_PRO.find(c => c.id === color)?.nombre || color;
      toast(`PRO ${nombre} de ${talla} ml: ${on ? 'disponible' : 'agotado'}`, on ? 'success' : 'info');
    }
  } catch (err) {
    console.error(err);
    disp = antes;
    toast('No se pudo guardar: ' + err.message, 'error');
  }
  pintarDisponibilidad();
});

onAuthStateChanged(auth, user => { if (user) { cargarTemporada(); cargarDisponibilidad(); } });
