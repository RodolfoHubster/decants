import { cuidarTeclado } from './teclado.js';
import { db, auth, collection, getDocs, query, where, onAuthStateChanged, doc, updateDoc, increment, getDoc, setDoc }
  from './firebase-config.js';
import { addItem, decrementItem, removeItem, clearCart as pureCleart,
         calcTotal, totalUnits, buildWhatsAppURL, getItemQty, MAX_QTY,
         saveCart, loadCart, clearSavedCart, cartExpiresInMinutes, revalidarCarrito, pedidoVencido, tallaPreelegida }
  from './cart.js?v=7';
import { descuentoDelCarrito, mensajeDescuento, totalConDescuento, resumenNiveles } from './descuento-cantidad.js';
import { perfumeURL, perfumeFullURL, getSlugFromHash, findBySlug, rutaProducto, slugDeBusqueda } from './slug.js?v=2';
import { similares } from './similares.js';
import { opcionesPro, sufijoPro, etiquetaTalla, COLORES_PRO } from './pro.js?v=2';
import { disponibilidadDe, tallaEncendida, coloresDe, colorParaTalla, coloresConAlguno } from './disponibilidad.js';
import { correoValido, suscripcion } from './newsletter.js';
import { imgCard, imgModal, imgCart, imgOg, imgThumb } from './cloudinary.js';
import { heroStats, pickShowcase, construirColecciones, barajar } from './hero.js';
import { resolverItemsPaquete, contarDisponibles, paqueteArmable } from './stock.js';
import { ahorroPorTalla } from './precios.js';
import { sorpresaDisponible, opcionesSorpresa, preciosDelCarrito, desgloseSorpresa } from './sorpresa.js';

// Temporada especial vigente (Halloween…) o null. La pone load() desde config/tienda.
let temporada = null;

// ── Página propia de cada perfume ───────────────────────────────
// producto.html carga este mismo archivo con <body data-pagina="producto">: la
// ficha usa el mismo código que antes era el modal (presentaciones, paquetes,
// Truco o Trato, Calaverita, carrito), pero mostrada como página.
const ES_PRODUCTO = document.body?.dataset.pagina === 'producto';

/** Link a la página del perfume. En localhost conserva ?temporada= y ?estres= para probar. */
function linkProducto(p) {
  const q = new URLSearchParams(window.location.search);
  const prueba = q.get('temporada');
  return rutaProducto(p) + (prueba ? `&temporada=${encodeURIComponent(prueba)}` : '')
    + (q.has('estres') ? '&estres=1' : '');
}

/** ?estres=1 en Live Server agrega productos de prueba con todo exagerado. */
const hayEstres = () => new URLSearchParams(window.location.search).has('estres')
  && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

// Los links viejos de la ficha (#/perfumes/slug) llevan a su página nueva.
if (!ES_PRODUCTO) {
  const slugViejo = getSlugFromHash();
  if (slugViejo) {
    const q = new URLSearchParams(window.location.search);
    q.set('p', slugViejo);
    window.location.replace('producto.html?' + q.toString());
  }
}
import { leerCache, guardarCache, borrarCache } from './catalogo-cache.js?v=4';
import { precargarImagen } from './imagenes.js';
import { parsearFicha } from './ficha.js';
import { significadoNota } from './notas-olfativas.js';
import { resolverInspirado } from './inspirado.js?v=2';
import { completoVisible, resumenCompleto, mensajeBuscaCompleto, completoDesdeDecant } from './completo-decant.js?v=2';
import { opcionesRapidas, precioDesde, eleccionCompleta, itemRapido } from './compra-rapida.js?v=3';
import { CLAVE_DUENO, CLAVE_ULTIMO_DIA, diaLocal, debeContar } from './visitas.js';
import { temporadaVigente, temporadaSimulada, paquetesDeTemporada, seleccionRequerida, ofreceTrucoOTrato, varianteModal, progresoScroll, datosTemporada, textosFranja, textosJuego } from './temporada.js?v=3';
import { DECO_NAVIDAD } from './deco-navidad.js';

// ── Visitas: una por persona al día, sin contar al dueño ──────────
const esDueno = (() => { try { return localStorage.getItem(CLAVE_DUENO) === '1'; } catch (e) { return false; } })();
(function contarVisita() {
  try {
    const hoy = diaLocal();
    if (!debeContar({ esDueno, ultimoDia: localStorage.getItem(CLAVE_ULTIMO_DIA), hoy, userAgent: navigator.userAgent })) return;
    localStorage.setItem(CLAVE_ULTIMO_DIA, hoy);
    setDoc(doc(db, 'visitas', hoy), { personas: increment(1) }, { merge: true })
      .catch(() => { try { localStorage.removeItem(CLAVE_ULTIMO_DIA); } catch (e) { /* sin storage */ } });
  } catch (e) { /* sin storage: no se cuenta */ }
})();

// ── Tipos fijos (chips del panel — mapean al campo `categoria` del perfume) ─
// Ícono de cada familia olfativa (viene de Firestore, campo `emoji`).
let iconosFamilia = {};

const escFicha = t => String(t ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TIPOS_PERMITIDOS = [
  { nombre: 'Diseñador', emoji: '<i class="bi bi-person-badge"></i>' },
  { nombre: 'Árabe',     emoji: '<i class="bi bi-moon-stars"></i>' },
  { nombre: 'Nicho',     emoji: '<i class="bi bi-gem"></i>' },
];

// ── Auth ───────────────────────────────────────────────
const adminBtn = document.getElementById('btn-admin');
if (adminBtn) adminBtn.classList.toggle('visible', esDueno);
onAuthStateChanged(auth, user => {
  // Los clientes no ven "Admin": solo tu navegador (fs_dueno) o si hay sesión.
  if (adminBtn) adminBtn.classList.toggle('visible', esDueno || !!user);
  if (adminBtn) adminBtn.href = user ? './admin/dashboard.html' : './login.html';
  const lbl = document.getElementById('btn-admin-label');
  if (lbl) lbl.textContent = user ? 'Dashboard' : 'Admin';
});

// ── Estado global ────────────────────────────────────────────
const PAGE_SIZE = 10;
let all = [], gF = '', modalData = null;
// Hasta que llega el catálogo no se busca: antes, escribir mientras cargaba
// mostraba "no encontramos" encima de las tarjetas de carga. load() vuelve a
// pintar con lo que haya en la caja.
let catalogoCargado = false;
// true si al abrir la ficha se agregó una entrada al historial (#/perfumes/...).
// Cerrarla debe regresar esa entrada, no apilar otra encima.
let fichaEnHistorial = false;
let currentPage = 1, filtered = [];
let cart = loadCart();

// Filtros avanzados
let activeFilters = {
  familias: [],
  tipos: [],   // filtra por p.categoria
  marcas: []
};

// ── Undo stack ────────────────────────────────────────────
let undoStack = [];
let undoTimer = null;
const UNDO_TIMEOUT = 5000;

function pushUndo(prevCart, label) {
  undoStack.push({ cart: prevCart, label });
  if (undoStack.length > 1) undoStack.shift();
  showUndoToast(label);
}

function showUndoToast(label) {
  clearTimeout(undoTimer);
  let t = document.getElementById('undo-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'undo-toast';
    t.innerHTML = `<span id="undo-msg"></span><button id="undo-btn" onclick="undoDelete()">Deshacer</button>`;
    document.body.appendChild(t);
  }
  document.getElementById('undo-msg').textContent = label;
  t.classList.add('show');
  undoTimer = setTimeout(() => { t.classList.remove('show'); undoStack = []; }, UNDO_TIMEOUT);
}

window.undoDelete = () => {
  if (!undoStack.length) return;
  const { cart: prev } = undoStack.pop();
  cart = prev;
  persistCart(); updateCartBadge(); renderCartDrawer(); patchGridBadges();
  if (modalData) syncModalCartBtn();
  const t = document.getElementById('undo-toast');
  if (t) t.classList.remove('show');
  clearTimeout(undoTimer);
  showToast('Acción deshecha');
};

// ── Helpers ───────────────────────────────────────────────
// Tamaños apagados (Ajustes → Disponibilidad: se acabaron esos envases) no se
// ofrecen: ni en la tarjeta ni en el "desde"; en la ficha salen "Agotado".
let disp = disponibilidadDe({});
// Descuento por cantidad (descuento-cantidad.js): config/tienda.descuentoCantidad;
// sin nada guardado, 3 → 5 %, 5 → 7 %, 10 → 10 %.
let confDescuento = null;
const descuentoActual = () => descuentoDelCarrito(cart, confDescuento);
const tallaALaVenta = (p, k) => p.tipo === 'paquete' || tallaEncendida(disp, k);
const hayColorPro = t => coloresDe(disp, t).length > 0;

function minPrecio(p) {
  const vals = Object.entries(p.precios || {}).filter(([k]) => tallaALaVenta(p, k)).map(([, v]) => Number(v)).filter(v => v > 0);
  if (vals.length) return Math.min(...vals);
  return Number(p.precio) || 9999;
}

window.syncMobileSearch = () => {
  const qEl = document.getElementById('q');
  const mEl = document.getElementById('q-mobile');
  if (qEl && mEl) qEl.value = mEl.value;
  renderGrid();
};

// ── Meta tags OG dinámicos ──────────────────────────────────
function setMetaTags({ title, description, image, url }) {
  document.title = title;
  const og = (prop, val) => { let el = document.querySelector(`meta[property="${prop}"]`); if (!el) { el = document.createElement('meta'); el.setAttribute('property', prop); document.head.appendChild(el); } el.setAttribute('content', val); };
  const nm = (name, val) => { let el = document.querySelector(`meta[name="${name}"]`); if (!el) { el = document.createElement('meta'); el.setAttribute('name', name); document.head.appendChild(el); } el.setAttribute('content', val); };
  og('og:title',       title);
  og('og:description', description);
  og('og:image',       image || '');
  og('og:url',         url || window.location.href);
  og('og:type',        'product');
  nm('description',    description);
}

/** Logo de marca, en absoluto: las vistas previas de WhatsApp y redes no
 *  resuelven rutas relativas. */
const LOGO_URL = window.location.origin +
  window.location.pathname.replace(/[^/]*$/, '') + 'assets/img/LogoOficial2.jpeg';

function resetMetaTags() {
  document.title = 'Fitoscents · Decants';
  setMetaTags({
    title:       'Fitoscents · Decants',
    description: 'Decants 100% originales de perfumes de diseñador desde 2ml. Tijuana, B.C.',
    // Sin esto, compartir el catálogo por WhatsApp mostraba una vista previa
    // sin imagen. El enlace del catálogo es justo el que más se reenvía.
    image:       LOGO_URL,
    url:         window.location.origin + window.location.pathname
  });
}

// ── Hero ────────────────────────────────────────────────────
function renderHero() {
  const stats = heroStats(all);
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('hstat-perfumes', stats.perfumes);
  setTxt('hstat-marcas', stats.marcas);
  setTxt('hstat-desde', stats.desde ? `$${stats.desde}` : '—');

  const visual = document.getElementById('hero-visual');
  if (!visual) return;

  // El orden de las colecciones se baraja en cada visita: quien vuelve no
  // se encuentra siempre el mismo escaparate.
  const colecciones = barajar(construirColecciones(all, 3));

  // Lista plana: se avanza perfume por perfume y la etiqueta va indicando
  // a qué colección pertenece el que se está viendo. Se toma el primero de
  // cada colección antes de repetir, para que los 7 no salgan todos del
  // mismo grupo.
  let lista = intercalar(colecciones).slice(0, MAX_ESCAPARATE);

  if (!lista.length) {
    // Sin colecciones completas, al menos mostrar algo del catálogo.
    lista = pickShowcase(all, MAX_ESCAPARATE).map(p => ({ perfume: p, coleccion: 'Del catálogo' }));
  }
  if (!lista.length) return;

  visual.hidden = false;
  iniciarCarrusel(lista);
}

/**
 * Recorta la descripción a 4 líneas y ofrece desplegarla.
 *
 * El botón solo aparece si el texto realmente se corta: en fichas cortas
 * no tiene sentido y estorba.
 */
function prepararDescripcion(descEl) {
  const btn = document.getElementById('modal-desc-more');
  if (!btn) return;

  descEl.classList.add('clamp');
  btn.textContent = 'Ver más';

  // Medición síncrona: leer scrollHeight ya fuerza el cálculo del layout.
  // Con requestAnimationFrame el botón no llegaba a aparecer si el cuadro
  // aún no había pintado un fotograma.
  btn.hidden = descEl.scrollHeight <= descEl.clientHeight + 2;

  btn.onclick = () => {
    const recortada = descEl.classList.toggle('clamp');
    btn.textContent = recortada ? 'Ver más' : 'Ver menos';
  };
}

/** Cuánto tarda un segmento en llenarse antes de pasar al siguiente perfume. */
const AVANCE_MS = 4500;

/** Cuántos perfumes entran al escaparate. Más segmentos se vuelven ilegibles. */
const MAX_ESCAPARATE = 7;

/** Píxeles de arrastre a partir de los cuales cuenta como deslizamiento. */
const UMBRAL_DESLIZ = 40;

/**
 * Toma un perfume de cada colección por turnos, en vez de agotar la primera.
 *
 * Sin esto, los 7 del escaparate saldrían casi todos del mismo grupo y la
 * etiqueta ("Para él", "Los clásicos") apenas cambiaría.
 */
function intercalar(colecciones) {
  const salida = [];
  const maxLargo = Math.max(0, ...colecciones.map(c => c.items.length));
  for (let vuelta = 0; vuelta < maxLargo; vuelta++) {
    for (const col of colecciones) {
      const p = col.items[vuelta];
      if (p) salida.push({ perfume: p, coleccion: col.label });
    }
  }
  return salida;
}

/**
 * Escaparate de una foto a la vez.
 *
 * Se avanza solo (cada segmento se llena en AVANCE_MS), deslizando el dedo,
 * con las flechas o tocando un segmento. Se detiene con el cursor encima,
 * mientras se arrastra y con la pestaña en segundo plano.
 */
function iniciarCarrusel(lista) {
  const frame  = document.getElementById('hero-frame');
  const shot   = document.getElementById('hero-shot');
  const img    = document.getElementById('hero-shot-img');
  const marca  = document.getElementById('hero-shot-marca');
  const nombre = document.getElementById('hero-shot-nombre');
  const chip   = document.getElementById('hero-col-label');
  const segsEl = document.getElementById('hero-segs');
  const prev   = document.getElementById('hero-prev');
  const next   = document.getElementById('hero-next');
  if (!shot || !img) return;

  // El avance se muestra siempre: es un indicador de progreso, no un adorno
  // en movimiento. `prefers-reduced-motion` sólo quita el fundido de la foto
  // (en el CSS), y se puede pausar con el cursor o el dedo, que es lo que
  // pide la norma de accesibilidad.
  const rota = lista.length > 1;
  let idx = 0, timer = null, actual = null;
  // Se consulta en cada cambio: si la persona activa "reducir movimiento" con la
  // página abierta, se respeta sin recargar.
  const sinMovimiento = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const tag = shot.querySelector('.hero-shot-tag');
  let arrastreDx = 0;   // cuánto se arrastró la foto con el dedo antes de soltar

  /**
   * Cambio tipo página: la foto que estaba sale hacia un lado mientras la nueva
   * entra por el otro. La que sale es una copia, así la real queda libre para
   * recibir la nueva imagen sin esperar a que termine la animación.
   */
  const deslizarSalida = (dir) => {
    if (sinMovimiento() || !img.getAttribute('src')) return;
    const fantasma = img.cloneNode(false);
    fantasma.removeAttribute('id');
    fantasma.className = 'hero-fantasma';
    fantasma.style.setProperty('--desde', `${arrastreDx}px`);
    fantasma.style.animation = `${dir > 0 ? 'hero-sale-izq' : 'hero-sale-der'} .5s var(--ease) both`;
    img.insertAdjacentElement('afterend', fantasma);
    const quitar = () => fantasma.remove();
    fantasma.addEventListener('animationend', quitar, { once: true });
    setTimeout(quitar, 900);   // por si animationend no llega (pestaña oculta)
  };

  // ── Segmentos ────────────────────────────────────────────────────────
  const rellenos = [];
  if (segsEl) {
    segsEl.textContent = '';
    segsEl.hidden = !rota;
    lista.forEach((item, n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hero-seg';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-label', `${item.perfume.nombre || 'Perfume'} (${n + 1} de ${lista.length})`);
      const f = document.createElement('i');
      f.className = 'hero-seg-fill';
      b.appendChild(f);
      b.addEventListener('click', () => { parar(); pintar(n, n > idx ? 1 : n < idx ? -1 : 0).then(arrancar); });
      segsEl.appendChild(b);
      rellenos.push(f);
    });
  }

  /** Deja llenos los ya vistos, vacíos los pendientes y anima el actual. */
  const pintarSegmentos = (animar = true) => {
    rellenos.forEach((f, n) => {
      f.style.transition = 'none';
      f.style.width = n < idx ? '100%' : '0%';
    });
    const actualEl = rellenos[idx];
    if (!actualEl) return;
    void actualEl.offsetWidth;                 // fuerza el reflow
    if (!animar || !rota) { actualEl.style.width = '100%'; return; }
    actualEl.style.transition = `width ${AVANCE_MS}ms linear`;
    actualEl.style.width = '100%';
  };

  const congelarSegmento = () => {
    const f = rellenos[idx];
    if (!f) return;
    const ancho = f.getBoundingClientRect().width;
    const total = f.parentElement.getBoundingClientRect().width || 1;
    f.style.transition = 'none';
    f.style.width = `${(ancho / total) * 100}%`;
  };

  // ── Precarga ─────────────────────────────────────────────────────────
  const urlDe = (n) => imgCard(lista[(n + lista.length) % lista.length].perfume.imagen);

  // ── Pintado ──────────────────────────────────────────────────────────
  // Cada llamada lleva su número: si el usuario desliza mientras una imagen
  // aún baja, la que llegue tarde se descarta en vez de pisar a la nueva.
  let generacion = 0;

  const pintar = async (i, dir = 0) => {
    const mia = ++generacion;
    const destino = (i + lista.length) % lista.length;
    const url = urlDe(destino);

    // Esperar a la foto para cambiar imagen y texto a la vez.
    await precargarImagen(url);
    if (mia !== generacion) return;              // llegó tarde: ya hay otra

    idx = destino;
    actual = lista[idx].perfume;

    if (dir) deslizarSalida(dir);

    // Reiniciar la animación de entrada: deslizándose si fue un cambio, con el
    // fundido de siempre si es la primera foto.
    img.style.animation = 'none';
    img.style.transition = 'none';
    img.style.transform = '';
    void img.offsetWidth;
    // Con "reducir movimiento" no hay deslizamiento, pero tampoco salto seco:
    // un fundido corto.
    img.style.animation = !dir ? ''
      : sinMovimiento() ? 'hero-fundido .3s ease both'
      : `${dir > 0 ? 'hero-entra-der' : 'hero-entra-izq'} .5s var(--ease) both`;
    arrastreDx = 0;
    if (tag && !sinMovimiento()) {
      tag.style.animation = 'none';
      void tag.offsetWidth;
      tag.style.animation = 'hero-tag-in .5s var(--ease) both';
    }

    img.src = url;
    img.alt = `${actual.marca || ''} ${actual.nombre || ''}`.trim();
    marca.textContent  = actual.marca || '';
    nombre.textContent = actual.nombre || '';
    chip.textContent   = lista[idx].coleccion;

    rellenos.forEach((f, n) => f.parentElement.setAttribute('aria-selected', String(n === idx)));
    pintarSegmentos();

    // Dejar lista la siguiente para que el salto sea instantáneo.
    precargarImagen(urlDe(idx + 1));
  };

  const parar = () => { clearTimeout(timer); timer = null; congelarSegmento(); };

  const arrancar = () => {
    if (!rota || timer || document.hidden) return;
    pintarSegmentos();
    timer = setTimeout(async () => {
      timer = null;
      await pintar(idx + 1, 1);
      arrancar();
    }, AVANCE_MS);
  };

  const irA = (delta) => { parar(); pintar(idx + delta, Math.sign(delta)).then(arrancar); };

  // ── Flechas ──────────────────────────────────────────────────────────
  if (prev) prev.addEventListener('click', (e) => { e.stopPropagation(); irA(-1); });
  if (next) next.addEventListener('click', (e) => { e.stopPropagation(); irA(1); });

  // ── Deslizamiento ────────────────────────────────────────────────────
  // Se distingue arrastrar de tocar: si el dedo recorrió más de UMBRAL_DESLIZ
  // se cambia de perfume y se anula el clic, para no abrir la ficha sin querer.
  let inicioX = 0, inicioY = 0, arrastrando = false, huboDesliz = false;

  // El arrastre nativo de imágenes (mouse) pintaba una copia fantasma de la foto.
  shot.addEventListener('dragstart', e => e.preventDefault());

  const alEmpezar = (x, y) => {
    inicioX = x; inicioY = y; arrastrando = true; huboDesliz = false; parar();
    // La animación de entrada fija el transform; hay que soltarla para arrastrar.
    img.style.animation = 'none';
  };

  const alMover = (x, y, ev) => {
    if (!arrastrando) return;
    const dx = x - inicioX, dy = y - inicioY;
    // Sólo se toma como deslizamiento si el gesto es más horizontal que
    // vertical; si no, se deja pasar el scroll de la página.
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
      huboDesliz = true;
      if (ev && ev.cancelable) ev.preventDefault();
      if (!sinMovimiento()) {
        arrastreDx = dx;
        img.style.transition = 'none';
        img.style.transform = `translateX(${dx}px)`;
      }
    }
  };

  const alTerminar = (x) => {
    if (!arrastrando) return;
    arrastrando = false;
    const dx = x - inicioX;
    if (Math.abs(dx) > UMBRAL_DESLIZ) irA(dx < 0 ? 1 : -1);
    else {
      // No alcanzó: la foto regresa a su lugar.
      img.style.transition = 'transform .25s var(--ease)';
      img.style.transform = '';
      arrastreDx = 0;
      huboDesliz = false;
      arrancar();
    }
  };

  if (frame) {
    frame.addEventListener('touchstart', (e) => {
      const t = e.touches[0]; alEmpezar(t.clientX, t.clientY);
    }, { passive: true });

    frame.addEventListener('touchmove', (e) => {
      const t = e.touches[0]; alMover(t.clientX, t.clientY, e);
    }, { passive: false });

    frame.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0]; alTerminar(t.clientX);
    }, { passive: true });

    frame.addEventListener('touchcancel', () => {
      arrastrando = false;
      img.style.transform = '';
      arrastreDx = 0;
      arrancar();
    }, { passive: true });
  }

  // ── Abrir la ficha ───────────────────────────────────────────────────
  shot.addEventListener('click', () => {
    if (huboDesliz) { huboDesliz = false; return; }   // fue un deslizamiento
    if (actual) window.location.href = linkProducto(actual);
  });

  // ── Pausas ───────────────────────────────────────────────────────────
  if (frame) {
    frame.addEventListener('mouseenter', parar);
    frame.addEventListener('mouseleave', arrancar);
    frame.addEventListener('focusin', parar);
    frame.addEventListener('focusout', arrancar);
  }
  // No gastar ciclos ni datos con la pestaña en segundo plano.
  document.addEventListener('visibilitychange', () => document.hidden ? parar() : arrancar());

  // Flechas del teclado, cuando el escaparate tiene el foco.
  if (frame) {
    frame.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft')  { e.preventDefault(); irA(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); irA(1); }
    });
  }

  pintar(0).then(arrancar);
}

// ── Skeletons ───────────────────────────────────────────────
// Esqueleto con las mismas clases que la tarjeta real (y su fila de tallas): así
// mide igual y al llegar los perfumes nada brinca de tamaño.
const TARJETA_ESQ = `
  <div class="pcard skel-pcard" aria-hidden="true">
    <div class="card-img skel"></div>
    <div class="card-body">
      <div class="card-marca"><span class="skel-txt" style="width:45%">&nbsp;</span></div>
      <div class="card-nombre"><span class="skel-txt" style="width:72%">&nbsp;</span></div>
      <div class="card-elige skel-txt"><span class="ce-txt">Desde $000</span></div>
    </div>
  </div>`;

function showSkeletons() {
  const g = document.getElementById('grid');
  if (g) g.innerHTML = TARJETA_ESQ.repeat(8);
  // En la página del perfume, los similares también reservan su lugar.
  const sim = document.getElementById('similares-lista');
  if (sim) {
    sim.innerHTML = TARJETA_ESQ.repeat(4);
    document.getElementById('similares').hidden = false;
  }
}

// ── Load data ───────────────────────────────────────────────

/** Trae el catálogo de Firestore. Son las 112 lecturas que la caché evita. */
async function traerDeFirestore() {
  const [perfSnap, famSnap, paqSnap, accSnap, confSnap] = await Promise.all([
    getDocs(query(collection(db, 'perfumes'), where('activo', '==', true))),
    getDocs(collection(db, 'familias_olfativas')),
    getDocs(query(collection(db, 'paquetes'), where('activo', '==', true))),
    getDocs(query(collection(db, 'accesorios'), where('activo', '==', true))),
    // Solo lo que la tienda necesita: tus costos (config/costosOperativos) ya no son públicos.
    getDoc(doc(db, 'config', 'tienda')).catch(() => null)
  ]);

  const tienda = confSnap && confSnap.exists() ? confSnap.data() : {};
  const disable2ml = !!tienda.disable2ml;

  const items = [];
  perfSnap.forEach(d => items.push({ id: d.id, ...d.data() }));
  paqSnap.forEach(d => items.push({ id: d.id, tipo: 'paquete', ...d.data() }));
  accSnap.forEach(d => items.push({ id: d.id, tipo: 'accesorio', marca: 'Accesorios', isAccesorio: true, ...d.data() }));

  // Familias: sólo las que tienen al menos 1 perfume activo
  const famUsadas = new Set(items.map(p => p.familia).filter(Boolean));
  let famData = [];
  famSnap.forEach(d => famData.push({ id: d.id, ...d.data() }));
  famData.sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999) || a.nombre.localeCompare(b.nombre));
  famData = famData.filter(f => famUsadas.has(f.nombre));

  return {
    all: items, disable2ml, famData, temporadaConfig: tienda.temporada || null, proExtra: Number(tienda.reforzadaVenta) || 0,
    tallasApagadas: Array.isArray(tienda.tallasApagadas) ? tienda.tallasApagadas : [],
    proApagados: tienda.proApagados || {},
    descuentoCantidad: tienda.descuentoCantidad || null,
  };
}

/** Pantalla de error con reintento: antes los esqueletos giraban sin fin. */
function mostrarErrorCarga(err) {
  console.error('No se pudo cargar el catálogo:', err);
  const esqueleto = document.querySelector('#modal .modal-box.cargando');
  if (esqueleto) {
    esqueleto.classList.remove('cargando');
    document.getElementById('modal').classList.remove('open');
    document.body.style.overflow = '';
  }
  if (ES_PRODUCTO) {
    document.getElementById('modal').hidden = true;
    document.getElementById('similares').hidden = true;
    const nf = document.getElementById('producto-no-encontrado');
    if (nf) {
      nf.hidden = false;
      nf.innerHTML = `<i class="bi bi-wifi-off" aria-hidden="true"></i>
        <h1>No pudimos cargar este perfume</h1>
        <p>Revisa tu conexión e inténtalo de nuevo. Si sigue igual, escríbenos por WhatsApp.</p>
        <button type="button" class="producto-volver" onclick="window.recargarCatalogo()"><i class="bi bi-arrow-clockwise"></i> Reintentar</button>`;
    }
    return;
  }
  const g = document.getElementById('grid');
  if (!g) return;
  g.innerHTML = `
    <div class="cat-error">
      <i class="bi bi-wifi-off"></i>
      <h3>No pudimos cargar el catálogo</h3>
      <p>Revisa tu conexión e inténtalo de nuevo. Si sigue igual, escríbenos por WhatsApp y te atendemos directo.</p>
      <div class="cat-error-btns">
        <button type="button" class="cat-error-retry" onclick="window.recargarCatalogo()">
          <i class="bi bi-arrow-clockwise"></i> Reintentar
        </button>
        <a class="cat-error-wa" href="https://wa.me/526648162623" target="_blank" rel="noopener">
          <i class="bi bi-whatsapp"></i> WhatsApp
        </a>
      </div>
    </div>`;
}

/** Reintento desde la pantalla de error: descarta lo guardado y vuelve a pedir. */
window.recargarCatalogo = () => {
  borrarCache();
  if (ES_PRODUCTO) { window.location.reload(); return; }
  load();
};

async function load() {
  showSkeletons();

  // Si la visita ya trajo el catálogo hace poco, se reusa: 0 lecturas.
  // Tú no (el panel marca tu navegador): lo que acabas de cambiar se ve al
  // recargar, sin esperar los 5 minutos de la copia.
  let datos = esDueno ? null : leerCache();
  if (!datos) {
    try {
      datos = await traerDeFirestore();
      guardarCache(datos);
    } catch (err) {
      mostrarErrorCarga(err);
      return;
    }
  }

  all = datos.all;
  catalogoCargado = true;
  if (buscador && !buscador.hidden) pintarBuscador();
  if (hayEstres()) {
    const { productosEstres } = await import('./prueba-estres.js');
    all = [...productosEstres(all), ...all];
  }
  window.disable2ml = datos.disable2ml;
  disp = disponibilidadDe({ disable2ml: datos.disable2ml, tallasApagadas: datos.tallasApagadas, proApagados: datos.proApagados });
  window.proExtra = Number(datos.proExtra) || 0;
  confDescuento = datos.descuentoCantidad || null;
  pintarTotales();
  iconosFamilia = Object.fromEntries((datos.famData || []).map(f => [f.nombre, f.emoji || '']));

  // Tipos: los 3 fijos — se usan para filtrar por p.categoria
  buildFilterPanelDynamic(TIPOS_PERMITIDOS, datos.famData);

  // Fuera de fechas (o apagada en Ajustes) no se toca nada: la tienda queda igual.
  temporada = temporadaSimulada(window.location.href) || temporadaVigente({ temporada: datos.temporadaConfig });
  aplicarTemporada();

  const params = new URLSearchParams(window.location.search);
  
  const gParam = params.get('genero') || params.get('tab');
  if (gParam) {
    const searchG = gParam.toLowerCase() === 'paquetes' ? 'paquete' : gParam.toLowerCase();
    const btn = Array.from(document.querySelectorAll('.ftab')).find(b => 
      (b.dataset.g || '').toLowerCase() === searchG
    );
    if (btn) {
      document.querySelectorAll('.ftab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      gF = btn.dataset.g || '';
    }
  }

  const fParam = params.get('f'); if (fParam) activeFilters.familias = fParam.split(',');
  const tParam = params.get('t'); if (tParam) activeFilters.tipos = tParam.split(',');
  const mParam = params.get('m'); if (mParam) activeFilters.marcas = mParam.split(',');
  
  document.querySelectorAll('.fcheck').forEach(chk => {
    const group = chk.dataset.group;
    if (activeFilters[group] && activeFilters[group].includes(chk.value)) {
      chk.checked = true;
    }
  });

  const qParam = params.get('q');
  if (qParam) {
    const qEl = document.getElementById('q');
    const qmEl = document.getElementById('q-mobile');
    // Si mientras cargaba ya escribiste otra cosa, eso manda (antes se ponía la
    // búsqueda de la dirección encima y al seguir escribiendo se juntaban).
    const escrito = (qEl && qEl.value) || (qmEl && qmEl.value) || '';
    if (qEl && !escrito) qEl.value = qParam;
    if (qmEl && !escrito) qmEl.value = qParam;
  }

  const sParam = params.get('orden');
  if (sParam) {
    const sortEl = document.getElementById('sort');
    if (sortEl) sortEl.value = sParam;
  }
  
  updateFilterBtnBadge();

  if (!ES_PRODUCTO) {
    renderHero();
    renderGrid();
    restaurarVuelta();
    ajustarAnclaCatalogo();
    if (params.get('buscar') === '1') {
      document.getElementById('catalogo')?.scrollIntoView({ block: 'start' });
      document.getElementById('q')?.focus({ preventScroll: true });
    }
  }
  // El pedido guardado se revisa contra el catálogo de hoy: si cambió un precio
  // o algo se agotó, el WhatsApp ya no sale con datos viejos.
  let avisoPedido = '';
  if (cart.length) {
    const rev = revalidarCarrito(cart, {
      buscar: id => all.find(x => x.id === id),
      disponible: prod => !agotadoEnTienda(prod),
      // Un PRO cuesta su talla + el extra; sin esto se "corregía" al precio normal.
      precioDe: (prod, size, it) => precioActualDeTalla(prod, size) + (it && it.pro ? (window.proExtra || 0) : 0),
      itemsDisponibles: items => !resolverItemsPaquete(items, all).some(i => i.agotado),
    });
    if (rev.quitados.length || rev.actualizados.length) {
      cart = rev.cart;
      persistCart();
      updateCartBadge();
      const partes = [];
      if (rev.quitados.length) partes.push(`ya no hay: ${rev.quitados.join(', ')}`);
      if (rev.actualizados.length) partes.push(`cambió el precio de: ${rev.actualizados.join(', ')}`);
      // Un solo aviso: el de "pedido restaurado" lo tapaba al instante.
      avisoPedido = `Actualizamos tu pedido (${partes.join(' · ')})`;
    }
  }
  if (cart.length) {
    // Los renglones guardados antes no traían temporada ni precio de extra.
    cart = cart.map(it => {
      const prod = all.find(x => x.id === it.id);
      if (!prod || prod.tipo !== 'paquete') return it;
      return { ...it, esPaquete: true, esSorpresa: !!prod.esSorpresa, temporada: prod.temporada || null, precioExtra: Number(prod.precioExtra) || 0 };
    });
    persistCart();
  }
  if (avisoPedido && !cart.length) showToast(avisoPedido);
  if (cart.length) {
    const mins = cartExpiresInMinutes();
    if (avisoPedido) showToast(avisoPedido);
    else showToast(`Pedido restaurado (${cart.length} item${cart.length > 1 ? 's' : ''})${mins ? ` · expira en ${mins} min` : ''}`);
    updateCartBadge();
  }

  if (ES_PRODUCTO) mostrarProducto();
}

// ── Poblar los 3 paneles dinámicos ────────────────────────────────
function buildFilterPanelDynamic(tiposData, famData) {
  // — Tipos de perfume (Diseñador / Árabe / Nicho → filtran por p.categoria)
  const tiposContainer = document.getElementById('filter-tipos-list');
  if (tiposContainer) {
    tiposContainer.innerHTML = tiposData.map(t =>
      `<label class="fcheck-label">
        <input type="checkbox" class="fcheck" data-group="tipos" value="${t.nombre}" onchange="onFilterChange()">
        <span>${t.emoji ? t.emoji + ' ' : ''}${t.nombre}</span>
      </label>`
    ).join('');
  }

  // — Familias olfativas (desde Firestore, solo las usadas en perfumes activos)
  const famContainer = document.getElementById('filter-familias-list');
  if (famContainer) {
    if (famData.length) {
      famContainer.innerHTML = famData.map(f =>
        `<label class="fcheck-label">
          <input type="checkbox" class="fcheck" data-group="familias" value="${f.nombre}" onchange="onFilterChange()">
          <span>${f.emoji ? f.emoji + ' ' : ''}${f.nombre}</span>
        </label>`
      ).join('');
    } else {
      famContainer.innerHTML = '<span style="font-size:12px;color:#555">Sin familias registradas</span>';
    }
  }

  // — Marcas (extraídas de los perfumes activos cargados)
  const marcasSet = new Set();
  all.forEach(p => { if (p.marca) marcasSet.add(p.marca.trim()); });
  const marcasContainer = document.getElementById('filter-marcas-list');
  if (marcasContainer) {
    const sorted = [...marcasSet].sort();
    marcasContainer.innerHTML = sorted.map(m =>
      `<label class="fcheck-label">
        <input type="checkbox" class="fcheck" data-group="marcas" value="${m}" onchange="onFilterChange()">
        <span>${m}</span>
      </label>`
    ).join('');
  }
}

// ── Panel filtros hamburguesa ─────────────────────────────────
window.toggleFilterPanel = () => {
  const panel   = document.getElementById('filter-panel');
  const overlay = document.getElementById('filter-overlay');
  const isOpen  = panel && panel.classList.contains('open');
  if (isOpen) {
    panel.classList.remove('open');
    if (overlay) overlay.classList.remove('open');
    document.body.classList.remove('filters-open');
  } else {
    panel.classList.add('open');
    if (overlay) overlay.classList.add('open');
    document.body.classList.add('filters-open');
  }
  updateFilterBtnBadge();
};

window.closeFilterPanel = () => {
  const panel   = document.getElementById('filter-panel');
  const overlay = document.getElementById('filter-overlay');
  if (panel)   panel.classList.remove('open');
  if (overlay) overlay.classList.remove('open');
  document.body.classList.remove('filters-open');
};

window.onFilterChange = () => {
  activeFilters.familias = getChecked('familias');
  activeFilters.tipos    = getChecked('tipos');
  activeFilters.marcas   = getChecked('marcas');
  updateFilterBtnBadge();
  renderGrid();
  verDesdeElPrimero();
};

function getChecked(group) {
  return [...document.querySelectorAll(`.fcheck[data-group="${group}"]:checked`)].map(el => el.value);
}

function updateFilterBtnBadge() {
  const total = activeFilters.familias.length + activeFilters.tipos.length + activeFilters.marcas.length;
  const badge = document.getElementById('filter-btn-badge');
  if (!badge) return;
  badge.textContent = total;
  badge.style.display = total > 0 ? 'flex' : 'none';
}

window.clearAllFilters = () => {
  document.querySelectorAll('.fcheck').forEach(el => el.checked = false);
  activeFilters = { familias: [], tipos: [], marcas: [] };
  const qEl = document.getElementById('q');
  const qmEl = document.getElementById('q-mobile');
  const sEl = document.getElementById('sort');
  if (qEl) qEl.value = '';
  if (qmEl) qmEl.value = '';
  if (sEl) sEl.value = 'relevancia';
  document.querySelectorAll('.ftab').forEach(b => b.classList.remove('active'));
  const firstTab = document.querySelector('.ftab');
  if (firstTab) firstTab.classList.add('active');
  gF = '';
  updateFilterBtnBadge();
  renderGrid();
};

window.addEventListener('hashchange', () => {
  if (ES_PRODUCTO) return;
  const slug = getSlugFromHash();
  if (slug) {
    const q = new URLSearchParams(window.location.search);
    q.set('p', slug);
    window.location.href = 'producto.html?' + q.toString();
    return;
  }
  const modal = document.getElementById('modal');
  if (slug) {
    const p = findBySlug(all, slug);
    if (p && (!modal || !modal.classList.contains('open'))) { openModal(p.id, false); fichaEnHistorial = true; }
  } else {
    if (modal && modal.classList.contains('open')) {
      modal.classList.remove('open');
      document.body.style.overflow = '';
      modalData = null;
      resetMetaTags();
    }
    fichaEnHistorial = false;
  }
});

function calcSavings(paquete, size) {
  if (paquete.tipo !== 'paquete' || paquete.esSorpresa || !paquete.items || paquete.items.length === 0) return { saving: 0, original: 0 };
  const pkgPrice = paquete.precios && paquete.precios[size] ? paquete.precios[size] : (paquete.ml == size ? paquete.precio : 0);
  if (!pkgPrice) return { saving: 0, original: 0 };
  
  let itemPrices = [];
  for (const item of paquete.items) {
    const perfume = all.find(x => x.id === item.id);
    if (perfume && perfume.precios && perfume.precios[size]) {
      itemPrices.push(Number(perfume.precios[size]));
    }
  }
  
  const requiredCount = paquete.esPersonalizable ? (paquete.maxSeleccion || 3) : paquete.items.length;
  if (itemPrices.length < requiredCount) return { saving: 0, original: 0 };
  
  // Use average price of the pool to show realistic savings instead of maximum possible
  const avgItemPrice = itemPrices.reduce((a,b) => a + b, 0) / itemPrices.length;
  let totalIndiv = Math.round(avgItemPrice * requiredCount);

  return {
    saving: totalIndiv > pkgPrice ? totalIndiv - pkgPrice : 0,
    original: totalIndiv > pkgPrice ? totalIndiv : 0
  };
}

/** Con muchos perfumes en un paquete, un buscador sobre su lista con scroll. */
function buscadorPaquete(items) {
  if (items.length <= 8) return '';
  return `<input class="pkg-buscar" type="search" placeholder="Buscar entre ${items.length} perfumes…" aria-label="Buscar perfume del paquete" autocomplete="off" oninput="filtrarPaquete(this)">`;
}
window.filtrarPaquete = input => {
  const lista = input.nextElementSibling;
  const q = input.value.trim();
  let hay = 0;
  [...lista.querySelectorAll('[data-busca]')].forEach(el => {
    const si = !q || matchSearch(q, el.dataset.busca);
    el.hidden = !si;
    el.style.display = si ? 'flex' : 'none';
    if (si) hay++;
  });
  lista.dataset.vacia = hay ? '' : '1';
};

function cardHTML(p) {
  let pills = '';
  let savingsTag = '';
  const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
  const sizes = Object.entries(pr).filter(([k, v]) => +v > 0 && tallaALaVenta(p, k)).sort((a, b) => +a[0] - +b[0]);

  if (p.tipo === 'paquete') {
    if (sizes.length > 0) {
      const sv0 = calcSavings(p, sizes[0][0]);
      pills = `<div class="card-desde">Desde ${sv0.original > 0 ? `<del>$${sv0.original}</del>` : ''}<b>$${sizes[0][1]}</b></div>`;
      const minSize = sizes[0][0];
      const sv = calcSavings(p, minSize);
      if (sv.saving > 0) {
        savingsTag = `<div class="savings-tag">Ahorras $${sv.saving}</div>`;
      }
    }
  } else if (rapidas(p).length) {
    pills = botonElige(p);
  } else if (agotadoEnTienda(p) && sizes.length) {
    pills = '<div class="card-desde agotado">Agotado por ahora</div>';
  } else if (sizes.length) {
    pills = `<div class="card-desde">Desde <b>$${Math.min(...sizes.map(([, v]) => +v))}</b></div>`;
  }
  
  const units = cart.filter(i => i.id === p.id).reduce((s, i) => s + i.qty, 0);
  // ─ imgCard: 400x400, WebP automático, q_auto:good ─
  const src = imgCard(p.imagen);
  const deTemporada = !!(temporada && p.tipo === 'paquete' && p.temporada === temporada.id);
  const etiqueta = deTemporada && p.esSorpresa
    ? '<div class="tag-temporada tag-sorpresa"><i class="bi bi-question-diamond-fill"></i> SORPRESA</div>'
    : deTemporada
    ? `<div class="tag-temporada"><i class="bi ${datosTemporada(temporada.id).icono}"></i> ${escFicha(datosTemporada(temporada.id).nombre.toUpperCase())}</div>`
    : (p.tipo === 'paquete' ? '<div class="tag-paquete"><i class="bi bi-box2-heart-fill"></i> PAQUETE</div>' : '');
  return `<a class="pcard ${p.tipo === 'paquete' ? 'pcard-paquete' : ''}${deTemporada ? ' pcard-temporada' : ''}" href="${linkProducto(p)}" data-id="${p.id}" ${p.tipo === 'paquete' ? 'style="border:1px solid var(--gold-b); box-shadow:0 4px 20px rgba(201,168,76,0.1);"' : ''}>
    <div class="card-img">
      ${etiqueta}
      ${savingsTag}
      ${src
        ? `<img src="${src}" alt="${p.nombre}" loading="lazy" width="400" height="400" decoding="async" draggable="false">`
        : `<div class="card-no-img"><i class="bi ${p.tipo === 'paquete' ? 'bi-box2-heart' : (p.tipo === 'accesorio' ? 'bi-bag' : 'bi-droplet')}"></i></div>`}
      ${agotadoEnTienda(p) ? `<div style="position:absolute;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;z-index:5;pointer-events:none;"><div style="background:#ef4444;color:white;padding:4px 12px;border-radius:20px;font-weight:bold;font-size:12px;letter-spacing:1px;box-shadow:0 2px 10px rgba(239,68,68,0.3);">AGOTADO</div></div>` : ''}
      ${units > 0 ? `<div class="card-in-cart"><i class="bi bi-bag-check-fill"></i>${units > 1 ? ` <span>${units}</span>` : ''}</div>` : ''}
      ${rapidas(p).length ? `<button type="button" class="card-quick${eleccionDe(p) ? ' activa' : ''}" aria-label="Agregar ${escFicha(p.nombre)} al pedido"><i class="bi bi-bag-plus"></i></button>` : ''}
    </div>
    <div class="card-body">
      <div class="card-marca" style="${p.tipo === 'paquete' ? 'color:var(--gold);' : ''}">${p.marca || (p.tipo === 'paquete' ? 'Combos Fitoscents' : '')}</div>
      <div class="card-nombre">${p.nombre}</div>
      ${pills || '<div class="card-desde">Sin precios</div>'}
    </div>
  </a>`;
}

// ── Temporada especial ───────────────────────────────────────────
/** Ahorro de un paquete en una talla: contra comprar sus perfumes por separado;
 *  si eso no se puede calcular, contra la talla chica (ahorroPorTalla). */
function ahorroPaquete(p, sizes, k, v) {
  const sv = calcSavings(p, k);
  return sv.saving > 0 ? sv.saving : ahorroPorTalla(sizes, k, v);
}

/** La decoración que no viene en el HTML (la de Halloween sí viene): se pone en sus lugares. */
const DECORACIONES = { navidad: DECO_NAVIDAD };
function ponerDecoracion(id) {
  const d = DECORACIONES[id];
  if (!d) return;
  const poner = (sel, html) => document.querySelectorAll(sel).forEach(el => { el.innerHTML = html; });
  poner('.deco-temporada', d.inicio);
  poner('.deco-pantalla', d.pantalla);
  poner('.modal-deco', d.modal);
  poner('.cart-empty-deco', d.carritoVacio);
}

/** Textos de la franja y la pestaña con los de la temporada (los de Ajustes mandan). */
function ponerTextosTemporada() {
  const d = datosTemporada(temporada.id);
  const { titulo, texto } = textosFranja(temporada);
  const h = document.getElementById('temporada-titulo');
  if (h) h.textContent = titulo;
  const p = h && h.parentElement.querySelector('p');
  if (p) { p.textContent = texto; p.hidden = !texto; }
  const kicker = document.querySelector('.tf-kicker i');
  if (kicker) kicker.className = `bi ${d.icono}`;
  const tab = document.getElementById('ftab-temporada');
  if (tab) {
    // El filtro compara la pestaña con el id de la temporada (en minúsculas).
    tab.dataset.g = d.nombre;
    tab.innerHTML = `<i class="bi ${d.icono}"></i> ${escFicha(d.nombre)}`;
  }
}

function aplicarTemporada() {
  if (!temporada) return;
  const paquetes = paquetesDeTemporada(all, temporada.id);
  document.documentElement.dataset.temporada = temporada.id;
  ponerDecoracion(temporada.id);
  ponerTextosTemporada();
  document.querySelectorAll('.deco-temporada, .deco-pantalla, .modal-deco, .cart-empty-deco').forEach(el => { el.hidden = false; });
  iniciarAranaScroll();
  // Sin paquetes cargados no hay pestaña ni franja vacías: solo el look.
  if (!paquetes.length) return;
  const tab = document.getElementById('ftab-temporada');
  if (tab) tab.hidden = false;
  pintarFranjaTemporada(paquetes);
}

function pintarFranjaTemporada(paquetes) {
  const franja = document.getElementById('temporada-franja');
  const cont = document.getElementById('temporada-carrusel');
  if (!franja || !cont) return;
  cont.innerHTML = paquetes.map(p => {
    const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
    const sizes = Object.entries(pr).filter(([, v]) => +v > 0).sort((a, b) => +a[0] - +b[0]);
    if (!sizes.length) return '';
    const desde = Math.min(...sizes.map(([, v]) => +v));
    const ahorro = Math.max(0, ...sizes.map(([k, v]) => ahorroPaquete(p, sizes, k, v)));
    const src = imgCard(p.imagen);
    const agotado = agotadoEnTienda(p);
    return `<a class="tf-card${agotado ? ' agotado' : ''}" role="listitem" href="${linkProducto(p)}">
      <span class="tf-img">${src
        ? `<img src="${src}" alt="${escFicha(p.nombre)}" loading="lazy" width="400" height="400" decoding="async" draggable="false">`
        : '<i class="bi bi-box2-heart"></i>'}
        ${agotado ? '<span class="tf-agotado">Agotado</span>' : ''}</span>
      <span class="tf-nombre">${escFicha(p.nombre)}</span>
      <span class="tf-precio">Desde $${desde}</span>
      ${p.esSorpresa && +p.precioExtra > 0
        ? `<span class="tf-ahorro">$${+p.precioExtra} con otro paquete</span>`
        : (ahorro > 0 ? `<span class="tf-ahorro">Ahorras $${ahorro}</span>` : '')}
    </a>`;
  }).join('');
  franja.hidden = false;
}

/** La arañita de la orilla baja con su hilo conforme bajas la página. */
function iniciarAranaScroll() {
  const caja = document.querySelector('.dp-scroll');
  if (!caja) return;
  let pendiente = false;
  const mover = () => {
    pendiente = false;
    const p = progresoScroll(window.scrollY, document.documentElement.scrollHeight, window.innerHeight);
    caja.style.setProperty('--bajada', p.toFixed(4));
  };
  window.addEventListener('scroll', () => {
    if (!pendiente) { pendiente = true; requestAnimationFrame(mover); }
  }, { passive: true });
  window.addEventListener('resize', mover, { passive: true });
  mover();
}

/**
 * El encabezado y la barra de filtros se quedan pegados arriba: al saltar al
 * catálogo ("Ver catálogo", la lupa) tapaban "Catálogo" y la primera fila.
 * Se aparta su alto real (cambia entre celular y compu).
 */
function ajustarAnclaCatalogo() {
  const cat = document.getElementById('catalogo');
  const barra = document.querySelector('.filter-bar');
  if (!cat || !barra) return;
  const arriba = parseFloat(getComputedStyle(barra).top) || (document.querySelector('header')?.offsetHeight || 0);
  cat.style.scrollMarginTop = `${Math.round(arriba + barra.offsetHeight + 8)}px`;
}
ajustarAnclaCatalogo();
window.addEventListener('resize', ajustarAnclaCatalogo, { passive: true });

// ── Buscador rápido (la lupa del encabezado) ─────────────────────────────
// Se abre encima de la página con la búsqueda lista: resultados al instante
// con foto, marca y "Desde $X", y tocar uno lleva a su página. Antes la lupa
// te bajaba al catálogo y había que buscar con el teclado tapando la lista.
let buscador = null;
let buscadorEnHistorial = false;

function itemBuscador(p) {
  const agotado = agotadoEnTienda(p);
  const desde = minPrecio(p);
  const precio = agotado
    ? '<span class="bq-agotado">Agotado</span>'
    : (desde < 9999 ? `<span class="bq-precio">Desde <b>$${desde}</b></span>` : '');
  const img = p.imagen ? `<img src="${imgCart(p.imagen)}" alt="" loading="lazy" decoding="async">` : '<i class="bi bi-droplet"></i>';
  const marca = p.tipo === 'paquete' ? 'Paquete' : (p.marca || '');
  return `<a class="bq-item${agotado ? ' agotado' : ''}" href="${rutaProducto(p)}">
    <span class="bq-img">${img}</span>
    <span class="bq-txt"><b>${escFicha(p.nombre)}</b><small>${escFicha(marca)}</small></span>
    ${precio}</a>`;
}

function pintarBuscador() {
  if (!buscador) return;
  const lista = buscador.querySelector('.bq-lista');
  const q = buscador.querySelector('.bq-input').value.trim();
  if (!catalogoCargado) { lista.innerHTML = '<p class="bq-nota">Cargando el catálogo…</p>'; return; }
  if (!q) {
    const pop = populares(all, 6, agotadoEnTienda);
    lista.innerHTML = pop.length ? `<p class="bq-titulo">Lo más buscado</p>${pop.map(itemBuscador).join('')}` : '';
    return;
  }
  const { lista: res, total } = buscarProductos(all, q, { limite: 8, agotado: agotadoEnTienda });
  if (!res.length) {
    const wa = `https://wa.me/526648162623?text=${encodeURIComponent(`Hola, ¿tienen ${q}?`)}`;
    lista.innerHTML = `<div class="bq-vacio"><p>No encontramos “${escFicha(q)}”.</p>
      <a href="${wa}" target="_blank" rel="noopener"><i class="bi bi-whatsapp"></i> Pregúntanos si lo conseguimos</a></div>`;
    return;
  }
  lista.innerHTML = res.map(itemBuscador).join('') + (total > res.length
    ? `<a href="#catalogo" class="bq-todos" data-ver-todos>Ver los ${total} resultados <i class="bi bi-arrow-right"></i></a>` : '');
}

/** "Ver los N resultados": la misma búsqueda en el catálogo de abajo. */
function verTodosEnCatalogo(q) {
  cerrarBuscador();
  const qEl = document.getElementById('q');
  if (ES_PRODUCTO || !qEl) { window.location.href = `./index.html?q=${encodeURIComponent(q)}#catalogo`; return; }
  qEl.value = q;
  renderGrid();
  ajustarAnclaCatalogo();
  document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function crearBuscador() {
  if (buscador) return buscador;
  buscador = document.createElement('div');
  buscador.className = 'bq';
  buscador.hidden = true;
  buscador.setAttribute('role', 'dialog');
  buscador.setAttribute('aria-modal', 'true');
  buscador.setAttribute('aria-label', 'Buscar perfume');
  buscador.innerHTML = `
    <div class="bq-caja">
      <div class="bq-barra">
        <i class="bi bi-search" aria-hidden="true"></i>
        <input class="bq-input" type="search" placeholder="Busca un perfume o marca…" autocomplete="off"
               enterkeyhint="search" aria-label="Buscar perfume o marca">
        <button type="button" class="bq-cerrar">Cerrar</button>
      </div>
      <div class="bq-lista"></div>
    </div>`;
  document.body.appendChild(buscador);
  const input = buscador.querySelector('.bq-input');
  input.addEventListener('input', pintarBuscador);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cerrarBuscador(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    // Uno solo: directo a él. Varios: todos en el catálogo.
    const items = buscador.querySelectorAll('.bq-item');
    if (items.length === 1) items[0].click(); else if (items.length) verTodosEnCatalogo(q);
  });
  buscador.addEventListener('click', e => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el) return;
    if (el === buscador || el.closest('.bq-cerrar')) { cerrarBuscador(); return; }
    if (el.closest('[data-ver-todos]')) { e.preventDefault(); verTodosEnCatalogo(input.value.trim()); return; }
    // Al ir a un perfume se esconde ya (si vuelves con "atrás", no sigue abierto).
    if (el.closest('.bq-item')) { buscador.hidden = true; document.documentElement.classList.remove('bq-abierto'); }
  });
  return buscador;
}

function cerrarBuscador({ desdeHistorial = false } = {}) {
  if (!buscador || buscador.hidden) return;
  buscador.hidden = true;
  document.documentElement.classList.remove('bq-abierto');
  const enHistorial = buscadorEnHistorial;
  buscadorEnHistorial = false;
  if (enHistorial && !desdeHistorial) history.back();
}

/** La lupa del encabezado: el buscador con la caja lista para escribir. */
window.buscarRapido = () => {
  const b = crearBuscador();
  b.hidden = false;
  document.documentElement.classList.add('bq-abierto');
  // El foco va dentro del toque: así el celular sí abre el teclado.
  b.querySelector('.bq-input').focus();
  pintarBuscador();
  // "Atrás" en el celular cierra el buscador en vez de salirse de la página.
  try { history.pushState({ buscador: true }, ''); buscadorEnHistorial = true; } catch (err) { /* sin historial */ }
};
window.addEventListener('popstate', () => { if (buscador && !buscador.hidden) cerrarBuscador({ desdeHistorial: true }); });

window.verPaquetesTemporada = () => {
  const tab = document.getElementById('ftab-temporada');
  if (tab && !tab.hidden) window.setG(tab);
  document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// Truco o Trato: en Truco se elige uno menos y el último lo escoge Fito.
window.modoTT = 'trato';
const hayTrucoOTrato = () => !!(modalData && temporada && ofreceTrucoOTrato(modalData, temporada.id));
const requeridos = () => seleccionRequerida(modalData, hayTrucoOTrato() ? window.modoTT : 'trato');
const esTruco = () => hayTrucoOTrato() && window.modoTT === 'truco';
/** Parte de la clave del carrito que distingue la selección (y el Truco del Trato). */
const sufijoCustom = () => '-' + window.customPackageSelections.map(x => x.id).sort().join(',') + (esTruco() ? '-sorpresa' : '');

window.setModoTT = (modo) => {
  window.modoTT = modo === 'truco' ? 'truco' : 'trato';
  document.querySelectorAll('.tt-op').forEach(b => {
    const on = b.dataset.modo === window.modoTT;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  // Al pasar a Truco sobra una elección: se suelta la última.
  const max = requeridos();
  while (window.customPackageSelections.length > max) {
    const quitado = window.customPackageSelections.pop();
    const chk = document.querySelector(`.custom-pkg-chk[value="${quitado.id}"]`);
    if (chk) chk.checked = false;
  }
  const titulo = document.getElementById('custom-pkg-titulo');
  if (titulo) titulo.textContent = `Arma tu paquete (Elige ${max}${esTruco() ? ' + 1 sorpresa' : ''}):`;
  const algun = document.querySelector('.custom-pkg-chk');
  if (algun) window.toggleCustomPkgItem({ checked: false, value: '__ninguno__', dataset: {} }, max);
  else syncModalCartBtn();
};

// ── Página de producto ───────────────────────────────────────────
window.verProducto = id => {
  const p = all.find(x => x.id === id);
  if (p) window.location.href = linkProducto(p);
};

function mostrarProducto() {
  const slug = slugDeBusqueda(window.location.search);
  const p = findBySlug(all, slug) || all.find(x => x.id === slug);
  if (!p) {
    document.getElementById('modal').hidden = true;
    document.getElementById('similares').hidden = true;
    const nf = document.getElementById('producto-no-encontrado');
    if (nf) nf.hidden = false;
    document.title = 'Perfume no encontrado — Fitoscents';
    return;
  }
  openModal(p.id, false);
  colocarFichaEnPagina();
  pintarMigas(p);
  pintarSimilares(p);
  requestAnimationFrame(animarPagina);
  const ex = document.getElementById('pro-sheet-extra');
  if (ex) ex.textContent = `+$${window.proExtra || 0}`;
  const cs = document.getElementById('pro-sheet-colores');
  if (cs) cs.innerHTML = coloresConAlguno(disp).map(c => `<span class="pro-chip"><i style="--c:${c.hex}"></i>${c.nombre}</span>`).join('');
}

// En escritorio la pirámide, duración y estela van en una franja a todo lo
// ancho, debajo de la foto y la compra: arriba quedan dos columnas parejas y las
// presentaciones y el botón de comprar se ven sin bajar (antes quedaba un hueco
// negro bajo la foto). En el celular va debajo del botón de comprar: primero
// la descripción corta y las presentaciones, luego pirámide, duración y estela.
// Los perfumes de un paquete hacen lo mismo en PC: con ellos en la columna de
// compra, esa columna crecía y dejaba el hueco bajo la foto. En el celular se
// quedan arriba de las presentaciones.
const ESCRITORIO = window.matchMedia('(min-width: 860px)');
function colocarFichaEnPagina() {
  const ficha = document.getElementById('modal-ficha');
  const caja = document.querySelector('#modal .modal-box');
  const ancla = document.querySelector('#modal .acciones-sitio') || document.querySelector('#modal .modal-actions');
  if (!ficha || !caja || !ancla) return;
  const paquete = document.getElementById('modal-paquete-items');
  const tallas = document.querySelector('#modal .modal-sizes-row');
  if (ESCRITORIO.matches) {
    if (ficha.parentElement !== caja) caja.appendChild(ficha);
    if (paquete && paquete.parentElement !== caja) caja.insertBefore(paquete, ficha);
  } else {
    if (ficha.previousElementSibling !== ancla) ancla.after(ficha);
    if (paquete && tallas && paquete.nextElementSibling !== tallas) tallas.before(paquete);
  }
}
if (ES_PRODUCTO) ESCRITORIO.addEventListener('change', colocarFichaEnPagina);

// Teléfono: Agregar al pedido y Dudas se quedan en su lugar (debajo de las
// tallas) mientras ese lugar se ve; cuando sale de la pantalla bajan a una
// barra flotante y regresan al volver a verse. El hueco se conserva para que
// la página no brinque.
function compraInteligente() {
  const sitio = document.querySelector('#modal .acciones-sitio');
  const acciones = sitio && sitio.querySelector('.modal-actions');
  if (!sitio || !acciones || !('IntersectionObserver' in window)) return;
  let visible = true;
  const suave = 'cubic-bezier(.2, .8, .2, 1)';
  const aplicar = () => {
    const flotar = !visible && !ESCRITORIO.matches;
    if (flotar === acciones.classList.contains('flotando')) return;
    const antes = acciones.getBoundingClientRect();
    if (flotar) sitio.style.minHeight = acciones.offsetHeight + 'px';
    acciones.classList.toggle('flotando', flotar);
    document.body.classList.toggle('compra-flotando', flotar);
    if (!acciones.animate) return;
    if (flotar) {
      // sube desde abajo
      acciones.animate([{ transform: 'translateY(110%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: suave });
    } else {
      // vuela desde la barra hasta su lugar debajo de las tallas
      const despues = acciones.getBoundingClientRect();
      acciones.animate([
        { transform: `translate(${antes.left - despues.left}px, ${antes.top - despues.top}px) scale(.94)`, opacity: .6 },
        { transform: 'none', opacity: 1 },
      ], { duration: 460, easing: suave });
    }
  };
  // arriba se descuenta el encabezado y la barra de volver, que lo tapan
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; aplicar(); }, { rootMargin: '-118px 0px 0px 0px' }).observe(sitio);
  ESCRITORIO.addEventListener('change', aplicar);
}
if (ES_PRODUCTO) compraInteligente();

// Animaciones al deslizar en la página del perfume. Van aunque el sistema pida
// menos movimiento: con "Efectos de animación" de Windows apagado no se veía
// ninguna, y el dueño las quiere.
function animarPagina() {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(entradas => entradas.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('visto');
    io.unobserve(e.target);
    // ya en su lugar se quita la clase: así vuelven sus propios hover
    setTimeout(() => { e.target.classList.remove('revela', 'visto'); e.target.style.transitionDelay = ''; }, 1400);
  }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.modal-ficha .ficha-tit, .modal-ficha .piso, .modal-ficha .medidores, .modal-ficha .uso, '
    + '.modal-box > #modal-paquete-items, .similares-head, .similares-lista > .pcard, .producto-fin, .footer-news, .footer-social').forEach(el => {
    if (el.getBoundingClientRect().top < innerHeight * .92) return;   // ya se ve: no se esconde
    el.classList.add('revela');
    const hermanos = el.parentElement ? [...el.parentElement.children].indexOf(el) : 0;
    if (el.matches('.pcard, .piso')) el.style.transitionDelay = Math.min(hermanos * .08, .32) + 's';
    io.observe(el);
  });

  // La foto se encoge y se desvanece al bajar (teléfono); la barra de volver se compacta.
  const foto = document.querySelector('#modal .modal-img');
  const barra = document.querySelector('.producto-barra');
  let pendiente = false;
  const alDeslizar = () => {
    pendiente = false;
    if (barra) barra.classList.toggle('compacta', scrollY > 8);
    if (!foto) return;
    if (ESCRITORIO.matches) { foto.style.removeProperty('--encoge'); return; }
    const p = Math.min(1, Math.max(0, scrollY / (foto.offsetHeight || 1)));
    foto.style.setProperty('--encoge', p.toFixed(3));
  };
  // mostrarProducto puede correr dos veces (caché y luego Firestore): un solo listener
  if (!animarPagina.escuchando) {
    animarPagina.escuchando = true;
    window.addEventListener('scroll', () => { if (!pendiente) { pendiente = true; requestAnimationFrame(alDeslizar); } }, { passive: true });
  }
  alDeslizar();
}

function pintarMigas(p) {
  const el = document.getElementById('producto-migas');
  if (!el) return;
  const prueba = new URLSearchParams(window.location.search).get('temporada');
  const extra = prueba ? `&temporada=${encodeURIComponent(prueba)}` : '';
  const grupo = p.tipo === 'paquete'
    ? { txt: 'Paquetes', href: `index.html?tab=paquetes${extra}` }
    : (['Caballero', 'Dama', 'Unisex'].includes(p.genero) ? { txt: p.genero, href: `index.html?genero=${p.genero}${extra}` } : null);
  el.innerHTML = `<a href="index.html${prueba ? `?temporada=${encodeURIComponent(prueba)}` : ''}">Inicio</a>
    ${grupo ? `<i class="bi bi-chevron-right" aria-hidden="true"></i><a href="${grupo.href}">${escFicha(grupo.txt)}</a>` : ''}
    <i class="bi bi-chevron-right" aria-hidden="true"></i><span aria-current="page">${escFicha(p.nombre)}</span>`;
}

function pintarSimilares(p) {
  const sec = document.getElementById('similares');
  const lista = document.getElementById('similares-lista');
  if (!sec || !lista) return;
  const items = similares(p, all, { n: 12, agotado: agotadoEnTienda });
  if (!items.length) { sec.hidden = true; return; }
  lista.innerHTML = items.map(cardHTML).join('');
  sec.hidden = false;
}

window.moverSimilares = dir => {
  const lista = document.getElementById('similares-lista');
  if (lista) lista.scrollBy({ left: dir * lista.clientWidth * 0.85, behavior: 'smooth' });
};

/** "← Volver": regresa al catálogo como lo dejaste (filtros y lugar de la lista). */
window.volverAlCatalogo = () => {
  let desdeCatalogo = false;
  try {
    const ref = new URL(document.referrer);
    desdeCatalogo = ref.origin === window.location.origin && !ref.pathname.endsWith('producto.html');
  } catch (e) { /* sin referrer */ }
  try { sessionStorage.setItem('fs_volver_click', '1'); } catch (e) { /* sin storage */ }
  if (desdeCatalogo && history.length > 1) { history.back(); return; }
  const prueba = new URLSearchParams(window.location.search).get('temporada');
  window.location.href = 'index.html' + (prueba ? `?temporada=${encodeURIComponent(prueba)}` : '');
};

// Al ir del catálogo a un perfume se guarda dónde ibas, para regresar ahí.
const CLAVE_VUELTA = 'fs_vuelta_catalogo';
if (!ES_PRODUCTO) {
  document.addEventListener('click', e => {
    if (!e.target.closest('a.pcard, a.tf-card')) return;
    try { sessionStorage.setItem(CLAVE_VUELTA, JSON.stringify({ y: window.scrollY, paginas: currentPage, url: window.location.search })); } catch (err) { /* sin storage */ }
  });
}

function restaurarVuelta() {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem(CLAVE_VUELTA) || 'null'); sessionStorage.removeItem(CLAVE_VUELTA); } catch (e) { return; }
  if (!v) return;
  const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
  let porBoton = false;
  try { porBoton = sessionStorage.getItem('fs_volver_click') === '1'; sessionStorage.removeItem('fs_volver_click'); } catch (e) { /* sin storage */ }
  const regreso = (nav && nav.type === 'back_forward') || porBoton;
  if (!regreso || v.url !== window.location.search) return;
  for (let n = 1; n < (v.paginas || 1); n++) window.loadMore();
  requestAnimationFrame(() => window.scrollTo(0, v.y || 0));
  setTimeout(() => window.scrollTo(0, v.y || 0), 150);
}

// ── Newsletter ────────────────────────────────────────────────────
// El id del documento es el correo: si ya existe, la regla no deja "volver a
// crearlo" y Firestore responde permission-denied — eso es "ya estabas".
window.suscribirNewsletter = async (form) => {
  const input = form.querySelector('input[type="email"]');
  const msg = form.parentElement.querySelector('.footer-news-msg');
  const btn = form.querySelector('button');
  const decir = (txt, tipo) => { msg.textContent = txt; msg.dataset.tipo = tipo; };
  if (!correoValido(input.value)) { decir('Revisa tu correo, parece que le falta algo.', 'error'); input.focus(); return; }
  const { id, datos } = suscripcion(input.value, ES_PRODUCTO ? 'producto' : 'tienda');
  btn.disabled = true;
  try {
    await setDoc(doc(db, 'suscriptores', id), datos);
    decir('¡Listo! Te llegarán las novedades cada martes.', 'ok');
    input.value = '';
  } catch (e) {
    if (e && e.code === 'permission-denied') { decir('¡Ya estabas en la lista! Te llegarán las novedades cada martes.', 'ok'); input.value = ''; }
    else decir('No se pudo guardar. Intenta de nuevo en un momento.', 'error');
  } finally {
    btn.disabled = false;
  }
};

// ── Render grid ───────────────────────────────────────────────
import { matchSearch, puntajeBusqueda, buscarProductos, populares } from './search-engine.js?v=3';

window.renderGrid = () => {
  if (!catalogoCargado) return;
  currentPage = 1;
  const qEl   = document.getElementById('q');
  const sEl   = document.getElementById('sort');
  const q     = qEl ? qEl.value.toLowerCase().trim() : '';
  const sort  = sEl ? sEl.value : 'relevancia';
  const sm = document.getElementById('sort-mobile');
  const normalize = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (sm && sm.value !== sort) sm.value = sort;

  filtered = all.filter(p => {
    if (q && !matchSearch(q, p.nombre + ' ' + (p.marca || ''))) return false;
    
    // Custom filter for Paquete vs Genero
    if (gF) {
      if (temporada && gF.toLowerCase() === temporada.id) {
        if (!(p.tipo === 'paquete' && p.temporada === temporada.id)) return false;
      } else if (gF === 'Paquete') {
        if (p.tipo !== 'paquete') return false;
      } else {
        if (p.tipo === 'paquete') {
          // Paquetes might have a category they belong to or they might be mixed
          if (p.categoria && p.categoria !== '' && p.categoria !== gF) return false;
        } else {
          if (p.genero !== gF) return false;
        }
      }
    } else {
      // If no gender filter is active, maybe show all, or hide packages? We show all.
    }

    if (activeFilters.familias.length && !activeFilters.familias.includes(p.familia)) return false;
    if (activeFilters.tipos.length && !activeFilters.tipos.some(
      t => normalize(t) === normalize(p.categoria || '')
    )) return false;
    if (activeFilters.marcas.length && !activeFilters.marcas.includes(p.marca)) return false;
    return true;
  });

  // Con búsqueda y orden "relevancia", primero lo que más coincide (antes "le
  // beau" sacaba primero los más vistos que solo se parecían).
  const puntos = q && sort === 'relevancia'
    ? new Map(filtered.map(p => [p, puntajeBusqueda(q, [p.nombre, `${p.marca || ''} ${p.nombre || ''}`])]))
    : null;

  filtered.sort((a, b) => {
    // 1. Agotados siempre al final
    const aAgotado = agotadoEnTienda(a);
    const bAgotado = agotadoEnTienda(b);
    if (aAgotado !== bAgotado) {
      return aAgotado ? 1 : -1;
    }

    if (puntos && puntos.get(a) !== puntos.get(b)) return puntos.get(b) - puntos.get(a);
    if (sort === 'relevancia')  return (b.clicks || 0) - (a.clicks || 0);
    if (sort === 'recientes')   return (b.creadoEn || 0) - (a.creadoEn || 0);
    if (sort === 'antiguos')    return (a.creadoEn || 0) - (b.creadoEn || 0);
    if (sort === 'az')          return a.nombre.localeCompare(b.nombre);
    if (sort === 'za')          return b.nombre.localeCompare(a.nombre);
    if (sort === 'marca')       return (a.marca || '').localeCompare(b.marca || '');
    const pa = minPrecio(a), pb = minPrecio(b);
    if (sort === 'precio_asc')  return pa - pb;
    if (sort === 'precio_desc') return pb - pa;
    return 0;
  });

  const badge = document.getElementById('count-badge');
  if (badge) badge.textContent = filtered.length + ' perfume' + (filtered.length !== 1 ? 's' : '');

  const g = document.getElementById('grid');
  if (!g) return;
  if (!filtered.length) {
    g.innerHTML = `<div class="empty-state"><i class="bi bi-search"></i><h3>Sin resultados</h3><p style="font-size:13px;color:#555">Intenta con otro nombre o quita los filtros.</p></div>`;
    updateLoadMore(); return;
  }
  g.innerHTML = filtered.slice(0, PAGE_SIZE).map(cardHTML).join('');
  updateLoadMore();
  syncFiltersToURL();
};

function syncFiltersToURL() {
  const url = new URL(window.location);
  
  if (gF) {
    const targetG = gF === 'Paquete' ? 'paquetes' : gF.toLowerCase();
    url.searchParams.set('genero', targetG);
  } else {
    url.searchParams.delete('genero');
  }
  url.searchParams.delete('tab'); // Clean up old 'tab' parameter

  if (activeFilters.familias.length) url.searchParams.set('f', activeFilters.familias.join(','));
  else url.searchParams.delete('f');
  
  if (activeFilters.tipos.length) url.searchParams.set('t', activeFilters.tipos.join(','));
  else url.searchParams.delete('t');
  
  if (activeFilters.marcas.length) url.searchParams.set('m', activeFilters.marcas.join(','));
  else url.searchParams.delete('m');
  
  const qEl = document.getElementById('q');
  const sortEl = document.getElementById('sort');
  
  if (qEl && qEl.value.trim()) url.searchParams.set('q', qEl.value.trim());
  else url.searchParams.delete('q');
  
  if (sortEl && sortEl.value !== 'relevancia') url.searchParams.set('orden', sortEl.value);
  else url.searchParams.delete('orden');
  
  window.history.replaceState({}, '', url);
}

function patchGridBadges() {
  document.querySelectorAll('.pcard[data-id]').forEach(card => {
    const id    = card.dataset.id;
    const units = cart.filter(i => i.id === id).reduce((s, i) => s + i.qty, 0);
    const img   = card.querySelector('.card-img');
    if (!img) return;
    let badge = img.querySelector('.card-in-cart');
    if (units > 0) {
      const html = `<i class="bi bi-bag-check-fill"></i>${units > 1 ? ` <span>${units}</span>` : ''}`;
      if (badge) { badge.innerHTML = html; }
      else { badge = document.createElement('div'); badge.className = 'card-in-cart'; badge.innerHTML = html; img.appendChild(badge); }
    } else { if (badge) badge.remove(); }
  });
}

function checkCartTTL() {
  const vencido = pedidoVencido();   // antes de loadCart(), que lo borra
  if (cart.length > 0 && loadCart().length === 0) {
    cart = [];
    // También pasa si lo vaciaron en otra página: ahí no hay nada que avisar.
    if (vencido) showToast('Tu carrito anterior expiró por inactividad');
    // Antes solo se vaciaba en memoria: el cajón seguía mostrando el pedido
    // viejo, el total decía $0 y los botones no encontraban nada que cambiar.
    updateCartBadge(); renderCartDrawer(); patchGridBadges();
    if (modalData) syncModalCartBtn();
    return true;
  }
  return false;
}

/** Ver el pedido cuenta como actividad: renueva sus 60 minutos si sigue vigente. */
function renovarPedido() {
  if (checkCartTTL()) return;
  // Primero lo guardado: la memoria puede venir de antes y borraría lo nuevo.
  refrescarPedido();
  if (cart.length) saveCart(cart);
}

// Al volver a la pestaña (p. ej. después de un rato en WhatsApp) se revisa el pedido.
document.addEventListener('visibilitychange', () => { if (!document.hidden) renovarPedido(); });

function persistCart() {
  if (cart.length) saveCart(cart);
  else clearSavedCart();
}

/** Lo guardado manda: otra página u otra pestaña pudo cambiar el pedido. */
function refrescarPedido() {
  cart = loadCart();
  updateCartBadge();
  if (document.getElementById('cart-drawer')?.classList.contains('open')) {
    renderCartDrawer();
  }
  patchGridBadges();
  syncModalCartBtn();
}

window.addEventListener('storage', (e) => {
  if (e.key === 'decants_cart') refrescarPedido();
});

// "Volver" usa el atrás del navegador, que puede revivir la página tal como quedó
// (bfcache): no corre load() y su carrito en memoria es el de antes de agregar.
// Sin esto lo recién agregado no se veía y, al guardarse encima, se perdía.
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  refrescarPedido();
  // restaurarVuelta() no corrió: su marca haría brincar la próxima carga normal.
  try {
    sessionStorage.removeItem('fs_volver_click');
    sessionStorage.removeItem(CLAVE_VUELTA);
  } catch (err) { /* sin storage */ }
});

window.loadMore = () => {
  currentPage++;
  const chunk = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const g = document.getElementById('grid');
  if (!g) return;
  chunk.forEach(p => { const d = document.createElement('div'); d.innerHTML = cardHTML(p); g.appendChild(d.firstElementChild); });
  updateLoadMore();
};

function updateLoadMore() {
  const shown = Math.min(currentPage * PAGE_SIZE, filtered.length);
  const wrap  = document.getElementById('load-more-wrap');
  const info  = document.getElementById('load-more-info');
  if (!wrap) return;
  if (filtered.length > PAGE_SIZE && shown < filtered.length) {
    wrap.style.display = 'flex';
    if (info) info.textContent = `Mostrando ${shown} de ${filtered.length}`;
  } else { wrap.style.display = 'none'; }
}

window.setG = btn => {
  document.querySelectorAll('.ftab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active'); gF = btn.dataset.g || '';
  renderGrid();
  verDesdeElPrimero();
};

/**
 * Si ya habías bajado y cambias la búsqueda, la pestaña o el orden, la lista
 * nueva empieza desde su primer perfume. Antes quedaba arriba, fuera de la
 * pantalla: buscabas y parecía que no había nada.
 */
function verDesdeElPrimero() {
  const g = document.getElementById('grid'), barra = document.querySelector('.filter-bar');
  if (!g || !barra || g.getBoundingClientRect().top >= barra.getBoundingClientRect().bottom - 4) return;
  document.getElementById('catalogo')?.scrollIntoView({ behavior: 'instant', block: 'start' });
}
document.getElementById('q')?.addEventListener('input', verDesdeElPrimero);
document.getElementById('sort')?.addEventListener('change', verDesdeElPrimero);

window.clearFilters = () => { clearAllFilters(); };

// El logo lleva al inicio. Si ya estás ahí no se recarga la página: sube hasta
// arriba y quita la búsqueda y los filtros que hubiera puestos.
document.querySelector('header .logo')?.addEventListener('click', e => {
  if (ES_PRODUCTO || e.ctrlKey || e.metaKey || e.shiftKey) return;   // con Ctrl se abre en otra pestaña
  e.preventDefault();
  clearAllFilters();
  history.replaceState(null, '', window.location.pathname + window.location.search);
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ── Modal ───────────────────────────────────────────────
window.openModal = (id, pushHash = false) => {
  const p = all.find(x => x.id === id);
  if (!p) return;
  modalData = p;
  // En temporada cada producto abre con uno de los 3 diseños (siempre el mismo).
  const cajaModal = document.querySelector('#modal .modal-box');
  if (cajaModal) {
    if (temporada) cajaModal.dataset.variante = varianteModal(p.id, datosTemporada(temporada.id).variantes);
    else delete cajaModal.dataset.variante;
  }
  // Quitar el esqueleto del link compartido ANTES de llenar: con .cargando el
  // contenido está oculto y prepararDescripcion() medía 0, así que el
  // "Ver más" quedaba escondido en descripciones largas.
  document.querySelector('#modal .modal-box')?.classList.remove('cargando');
  const colName = p.tipo === 'paquete' ? 'paquetes' : 'perfumes';
  // Los perfumes que abres tú no cuentan como interés de clientes.
  if (!esDueno) updateDoc(doc(db, colName, id), { clicks: increment(1) }).catch(() => {});

  if (pushHash) {
    window.location.hash = '/perfumes/' + perfumeURL(p).replace('#/perfumes/', '');
    fichaEnHistorial = true;
  }
  const precio = minPrecio(p);

  // ─ imgOg: 1200x630 para Open Graph / compartir en redes ─
  setMetaTags({
    title:       `${p.nombre}${p.marca ? ' · ' + p.marca : ''} — Fitoscents`,
    description: `Decant original de ${p.nombre}${p.marca ? ' de ' + p.marca : ''} desde $${precio} MXN. ${p.descripcion || ''}`.trim(),
    image:       imgOg(p.imagen) || '',
    url:         perfumeFullURL(p)
  });

  // ─ imgModal: 800x800, q_auto:best para el detalle ─
  const modalSrc = imgModal(p.imagen);
  document.getElementById('modal-img').innerHTML = modalSrc
    ? `<img src="${modalSrc}" alt="${p.nombre}" width="800" height="800" decoding="async">`
    : `<div class="modal-img-placeholder"><i class="bi ${p.tipo === 'paquete' ? 'bi-box2-heart' : (p.tipo === 'accesorio' ? 'bi-bag' : 'bi-droplet')}"></i></div>`;
  document.getElementById('modal-nombre').textContent = p.nombre;
  document.getElementById('modal-marca').textContent  = p.marca || '';
  const descEl = document.getElementById('modal-desc');
  const ficha = parsearFicha(p.descripcion);
  descEl.textContent = ficha.estructurada ? ficha.frase : (p.descripcion || 'Sin descripción disponible.');
  pintarEtiquetas(p);
  pintarFicha(ficha);
  pintarInspirado(p);
  pintarCompleto(p);
  prepararDescripcion(descEl);

  window.customPackageSelections = [];
  window.modoTT = 'trato';

  const pqItemsEl = document.getElementById('modal-paquete-items');
  if (p.tipo === 'paquete' && p.items && p.items.length) {
    // Los items del paquete son una copia vieja: hay que preguntarle al
    // catálogo vivo cuáles siguen disponibles antes de ofrecerlos.
    const itemsPq = resolverItemsPaquete(p.items, all);
    if (p.esPersonalizable) {
      const maxSel = p.maxSeleccion || 3;
      const disponibles = contarDisponibles(itemsPq);
      const armable = paqueteArmable(itemsPq, maxSel);
      pqItemsEl.innerHTML = `
        ${temporada && ofreceTrucoOTrato(p, temporada.id) ? (j => `
        <div class="tt-selector" role="radiogroup" aria-label="${escFicha(j.titulo)}">
          <button type="button" class="tt-op on" data-modo="trato" role="radio" aria-checked="true" onclick="setModoTT('trato')">
            <strong><i class="bi ${j.elegir.icono}"></i> ${escFicha(j.elegir.nombre)}</strong><small>${escFicha(j.elegir.detalle)}</small>
          </button>
          <button type="button" class="tt-op" data-modo="truco" role="radio" aria-checked="false" onclick="setModoTT('truco')">
            <strong><i class="bi ${j.sorpresa.icono}"></i> ${escFicha(j.sorpresa.nombre)}</strong><small>${escFicha(j.sorpresa.detalle)}</small>
          </button>
        </div>`)(textosJuego(temporada.id, maxSel)) : ''}
        <div style="margin-top:10px; margin-bottom:8px; font-size:11px; font-weight:600; color:var(--gold); text-transform:uppercase; letter-spacing:1px; display:flex; justify-content:space-between;">
          <span id="custom-pkg-titulo">Arma tu paquete (Elige ${maxSel}):</span>
          <span id="custom-pkg-count">0 / ${maxSel}</span>
        </div>
        ${!armable ? `
        <div style="margin-bottom:8px; padding:8px 12px; border-radius:8px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.35); color:#fca5a5; font-size:12px; line-height:1.4;">
          <i class="bi bi-exclamation-triangle-fill"></i> Por ahora solo hay ${disponibles} de ${maxSel} perfumes disponibles en este paquete. Escríbenos por WhatsApp y te decimos cuándo vuelve.
        </div>` : ''}
        ${buscadorPaquete(itemsPq)}
        <div class="pkg-lista">
          ${itemsPq.map(i => `
            <label class="custom-pkg-label" data-busca="${escFicha(`${i.nombre} ${i.marca || ''}`)}" style="cursor:${i.agotado ? 'not-allowed' : 'pointer'}; display:flex; align-items:center; gap:12px; background:var(--bg-card2); padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,0.05); transition:background 0.2s;${i.agotado ? ' opacity:0.45;' : ''}">
              <input type="checkbox" class="custom-pkg-chk" value="${i.id}" data-name="${i.nombre}"${i.agotado ? ' data-agotado="1" disabled' : ''} onchange="toggleCustomPkgItem(this, ${maxSel})" style="width:18px;height:18px;accent-color:var(--gold);${i.agotado ? 'cursor:not-allowed;' : ''}">
              <div style="width:40px; height:40px; border-radius:6px; overflow:hidden; background:var(--bg-card); flex-shrink:0; box-shadow:0 2px 8px rgba(0,0,0,0.2);${i.agotado ? ' filter:grayscale(1);' : ''}" onclick="event.preventDefault(); window.showZoom('${i.imagen || ''}')">
                ${i.imagen ? `<img src="${imgCart(i.imagen)}" style="width:100%; height:100%; object-fit:cover;">` : '<i class="bi bi-droplet" style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-faint);font-size:16px;"></i>'}
              </div>
              <div style="flex:1;">
                <div style="font-weight:600; font-size:13.5px; color:var(--text); line-height:1.2;${i.agotado ? ' text-decoration:line-through;' : ''}">${i.nombre}</div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${i.marca || ''}</div>
              </div>
              ${i.agotado ? `<span style="flex-shrink:0; background:#ef4444; color:#fff; padding:2px 8px; border-radius:20px; font-size:9px; font-weight:700; letter-spacing:0.5px;">AGOTADO</span>` : ''}
            </label>
          `).join('')}
        </div>
      `;
    } else if (p.esSorpresa) {
      const opciones = opcionesSorpresa(itemsPq);
      pqItemsEl.innerHTML = `
        <div class="sorpresa-caja">
          <i class="bi bi-question-diamond-fill" aria-hidden="true"></i>
          <div>
            <strong>${escFicha(datosTemporada(p.temporada || (temporada && temporada.id)).caja.titulo)}</strong>
            <span>${opciones ? `Sale de entre ${opciones} perfume${opciones === 1 ? '' : 's'} que tenemos hoy. Fito lo elige al preparar tu pedido.` : escFicha(datosTemporada(p.temporada || (temporada && temporada.id)).caja.vacia)}</span>
            ${+p.precioExtra > 0 ? `<span class="sorpresa-extra">En 3 ml queda en $${+p.precioExtra} si la llevas con otro paquete de temporada.</span>` : ''}
          </div>
        </div>`;
    } else {
      pqItemsEl.innerHTML = `
        <div style="margin-top:10px; margin-bottom:8px; font-size:11px; font-weight:600; color:var(--gold); text-transform:uppercase; letter-spacing:1px;">Perfumes incluidos en el paquete (${itemsPq.length}):</div>
        ${buscadorPaquete(itemsPq)}
        <div class="pkg-lista">
          ${itemsPq.map(i => `
            <div onclick="window.showZoom('${i.imagen || ''}')" title="Ver imagen" data-busca="${escFicha(`${i.nombre} ${i.marca || ''}`)}" style="cursor:pointer; display:flex; align-items:center; gap:12px; background:var(--bg-card2); padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,0.05); transition:background 0.2s, transform 0.1s;${i.agotado ? ' opacity:0.45;' : ''}" onmouseover="this.style.background='rgba(255,255,255,0.05)'; this.style.transform='scale(1.01)';" onmouseout="this.style.background='var(--bg-card2)'; this.style.transform='scale(1)';">
              <div style="width:40px; height:40px; border-radius:6px; overflow:hidden; background:var(--bg-card); flex-shrink:0; box-shadow:0 2px 8px rgba(0,0,0,0.2);${i.agotado ? ' filter:grayscale(1);' : ''}">
                ${i.imagen ? `<img src="${imgCart(i.imagen)}" style="width:100%; height:100%; object-fit:cover;">` : '<i class="bi bi-droplet" style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-faint);font-size:16px;"></i>'}
              </div>
              <div style="flex:1;">
                <div style="font-weight:600; font-size:13.5px; color:var(--text); line-height:1.2;${i.agotado ? ' text-decoration:line-through;' : ''}">${i.nombre}</div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${i.marca || ''}</div>
              </div>
              ${i.agotado
                ? `<span style="flex-shrink:0; background:#ef4444; color:#fff; padding:2px 8px; border-radius:20px; font-size:9px; font-weight:700; letter-spacing:0.5px;">AGOTADO</span>`
                : `<i class="bi bi-zoom-in" style="color:var(--text-faint); font-size:16px;"></i>`}
            </div>
          `).join('')}
        </div>
      `;
    }
    pqItemsEl.style.display = 'block';
  } else {
    if (pqItemsEl) pqItemsEl.style.display = 'none';
  }

  const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
  const sizes = Object.entries(pr).filter(([, v]) => +v > 0).sort((a, b) => +a[0] - +b[0]);

  const sizesLabel = document.querySelector('.modal-sizes-label');

  const isAgotado = agotadoEnTienda(p);
  let pillsHTML = '';
  if (p.tipo === 'paquete') {
    pillsHTML = sizes.length
      ? sizes.map(([k, v]) => {
          const sv = calcSavings(p, k);
          const savingHtml = sv.saving > 0 ? `<span class="pill-saving">Ahorras $${sv.saving}</span>` : '';
          const crossHtml = sv.original > 0 ? `<del>$${sv.original}</del>` : '';
          return `<button class="mpill mpill-paq${isAgotado ? ' agotada' : ''}" data-size="Paquete ${k}" data-price="${v}" ${isAgotado ? 'disabled' : 'onclick="selPill(this)"'}><span class="paq-precio">${crossHtml}<b>$${v} MXN</b> <small>(${k}ml)</small></span>${savingHtml}</button>`;
        }).join('')
      : '<span style="font-size:13px;color:#555">Sin presentaciones disponibles.</span>';
  } else {
    pillsHTML = sizes.length
      ? sizes.map(([k, v]) => {
          const apagada = !tallaEncendida(disp, k);
          const isSizeAgotado = isAgotado || apagada;
          // Nunca se muestra el precio por ml: invita a compararlo con la
          // botella completa (que sale a un tercio) y ahí el decant siempre
          // pierde. El empujón a la talla grande se da en positivo, con el
          // ahorro frente a comprar varias chicas.
          const ahorro = ahorroPorTalla(sizes, k, v);
          let label = `${k}ml — $${v}`;
          if (apagada && !isAgotado) label += ' (Agotado)';
          else if (ahorro > 0) label += `<span class="pill-ahorro">Ahorras $${ahorro}</span>`;

          return `<button class="mpill" data-size="${k}" data-price="${v}" ${isSizeAgotado ? 'disabled style="text-decoration:line-through; opacity:0.5; cursor:not-allowed;"' : 'onclick="selPill(this)"'}>${label}</button>`;
        }).join('')
      : '<span style="font-size:13px;color:#555">Sin presentaciones disponibles.</span>';
  }
  // PRO (decant reforzado): 5 y 10 ml a +$extra; el cliente elige el color.
  const pros = (p.tipo === 'paquete' || p.tipo === 'accesorio' || isAgotado) ? [] : opcionesPro(pr, window.proExtra, hayColorPro);
  if (pros.length) {
    pillsHTML += pros.map(o => `<button class="mpill mpill-pro" data-size="${o.talla}" data-price="${o.precio}" data-pro="1" onclick="selPill(this)">${o.talla}ml <b class="pro-tag">PRO</b> — $${o.precio}</button>`).join('');
  }
  window.colorPro = window.colorPro || COLORES_PRO[0].id;
  const proInfo = document.getElementById('pro-info');
  if (proInfo) proInfo.hidden = !pros.length;
  const pillsEl = document.getElementById('modal-pills');
  pillsEl.innerHTML = pillsHTML;
  pintarPromoFicha(isAgotado ? null : p);

  // Ningún tamaño viene marcado, salvo que no haya más opción o ya lleve uno (cart.js).
  const opciones = [...pillsEl.querySelectorAll('.mpill:not(:disabled)')];
  if (sizesLabel) sizesLabel.style.display = opciones.length <= 1 ? 'none' : 'block';
  const enPedido = cart.filter(i => i.id === p.id && !i.customItems);
  const elegida = tallaPreelegida(opciones.map(el => ({ size: el.dataset.size, pro: !!el.dataset.pro })), enPedido);
  if (elegida !== -1) {
    opciones[elegida].classList.add('sel');
    const pro = opciones[elegida].dataset.pro && enPedido.filter(i => i.pro).pop();
    if (pro && pro.color) window.colorPro = pro.color;
  }

  syncModalCartBtn();
  // Cada perfume empieza desde arriba: si no, se heredaba el scroll del
  // anterior. En el teléfono se desplaza la hoja; en escritorio, la columna.
  document.querySelectorAll('#modal .modal-box, #modal .modal-content').forEach(el => { el.scrollTop = 0; });
  document.querySelector('#modal .modal-box')?.classList.remove('cargando');
  document.getElementById('modal').classList.add('open');
  if (!ES_PRODUCTO) document.body.style.overflow = 'hidden';
  actualizarPanelPro();
};

/** Categoría, concentración, familia y género como etiquetas con ícono. */
function pintarEtiquetas(p) {
  const el = document.getElementById('modal-tags');
  if (!el) return;
  if (p.tipo === 'paquete' || p.tipo === 'accesorio') { el.innerHTML = ''; return; }
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const cat = TIPOS_PERMITIDOS.find(t => norm(t.nombre) === norm(p.categoria));
  const genero = { caballero: 'bi-gender-male', dama: 'bi-gender-female', unisex: 'bi-gender-ambiguous' }[norm(p.genero)];
  const tag = (icono, texto, extra = '') => `<span class="mtag ${extra}">${icono}${escFicha(texto)}</span>`;
  el.innerHTML = [
    cat ? tag(cat.emoji, cat.nombre, 'mtag-cat') : '',
    p.tipo ? tag('<i class="bi bi-droplet-half"></i>', p.tipo) : '',
    p.familia ? tag(iconosFamilia[p.familia] || '<i class="bi bi-flower1"></i>', p.familia) : '',
    genero ? tag(`<i class="bi ${genero}"></i>`, p.genero) : '',
  ].join('');
}

/** La pirámide olfativa, la duración, la estela y cuándo usarlo. */
function pintarFicha(f) {
  const el = document.getElementById('modal-ficha');
  if (!el) return;
  if (!f.estructurada) { el.hidden = true; el.innerHTML = ''; return; }

  // Las que tienen significado (notas-olfativas.js) son botones: al pasar el cursor o tocarlas sale su globito.
  const nota = n => significadoNota(n)
    ? `<button type="button" class="nota" data-nota="${escFicha(n)}">${escFicha(n)}</button>`
    : `<span class="nota">${escFicha(n)}</span>`;
  const notas = arr => `<div class="notas">${arr.map(nota).join('')}</div>`;
  const conSignificado = [...f.salida, ...f.corazon, ...f.fondo, ...f.notas].some(n => significadoNota(n));
  const piso = (n, titulo, ayuda, arr) => arr.length
    ? `<div class="piso piso-${n}"><div class="piso-tit">${titulo}<small>${ayuda}</small></div>${notas(arr)}</div>` : '';
  const piramide = f.notas.length
    ? `<div class="piso piso-3"><div class="piso-tit">Notas</div>${notas(f.notas)}</div>`
    : piso(1, 'Salida', 'los primeros minutos', f.salida)
      + piso(2, 'Corazón', 'el alma del perfume', f.corazon)
      + piso(3, 'Fondo', 'lo que se queda en la piel', f.fondo);

  const barras = n => `<div class="barras">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const mayus = t => t.charAt(0).toUpperCase() + t.slice(1);
  const medidores = (f.duracion || f.estela) ? `<div class="medidores">
      ${f.duracion ? `<div class="medidor"><span>Duración</span><b>${escFicha(f.duracion)}</b>${barras(f.duracionNivel)}</div>` : ''}
      ${f.estela ? `<div class="medidor"><span>Estela</span><b>${escFicha(mayus(f.estela))}</b>${barras(f.estelaNivel)}</div>` : ''}
    </div>` : '';

  const iconoClima = c => /fr[ií]o/i.test(c) ? 'bi-snow' : /c[aá]lido/i.test(c) ? 'bi-thermometer-sun' : 'bi-calendar-heart';
  const uso = (f.momento.length || f.clima) ? `<div class="uso">
      ${f.momento.map(m => `<span class="mtag"><i class="bi ${m === 'Noche' ? 'bi-moon-stars' : 'bi-sun'}"></i>${m}</span>`).join('')}
      ${f.clima ? `<span class="mtag"><i class="bi ${iconoClima(f.clima)}"></i>${escFicha(f.clima)}</span>` : ''}
    </div>` : '';

  const ayuda = conSignificado
    ? '<small class="ficha-ayuda"><span class="con-cursor">Pasa el cursor por</span><span class="con-dedo">Toca</span> una nota para saber qué es</small>' : '';
  el.innerHTML = `<div class="ficha-tit"><i class="bi bi-triangle"></i> Pirámide olfativa${ayuda}</div>
    <div class="piramide">${piramide}</div>${medidores}${uso}`;
  el.hidden = false;
}

// ── Globito de las notas ─────────────────────────────────────────
// Con mouse sale al pasar el cursor; en el teléfono, al tocar la nota (otro
// toque, o tocar fuera o desplazarse, lo cierra). Es uno solo, pegado al body,
// para que no lo recorte la pirámide ni la hoja del modal.
const conCursor = window.matchMedia('(hover: hover) and (pointer: fine)');
let globo = null, notaActiva = null;

function mostrarGlobo(chip) {
  const s = significadoNota(chip.dataset.nota);
  if (!s) return;
  if (!globo) {
    globo = document.createElement('div');
    globo.className = 'nota-globo';
    globo.id = 'nota-globo';
    globo.setAttribute('role', 'tooltip');
    document.body.appendChild(globo);
  }
  ocultarGlobo();
  notaActiva = chip;
  chip.classList.add('activa');
  chip.setAttribute('aria-describedby', 'nota-globo');
  globo.innerHTML = `<small>${escFicha(s.tipo)}</small><b>${escFicha(s.nombre)}</b><p>${escFicha(s.texto)}</p>`;
  globo.style.left = '0px'; globo.style.top = '0px';
  const r = chip.getBoundingClientRect();
  const ancho = globo.offsetWidth, alto = globo.offsetHeight, margen = 10;
  // Arriba de la nota; si no cabe (la nota está pegada al borde de arriba), abajo.
  const arriba = r.top - alto - 12 > margen;
  const left = Math.min(Math.max(margen, r.left + r.width / 2 - ancho / 2), window.innerWidth - ancho - margen);
  globo.style.left = `${left}px`;
  globo.style.top = `${arriba ? r.top - alto - 10 : r.bottom + 10}px`;
  globo.style.setProperty('--flecha', `${r.left + r.width / 2 - left}px`);
  globo.classList.toggle('abajo', !arriba);
  void globo.offsetWidth;   // para que la entrada se anime también al pasar de una nota a otra
  globo.classList.add('visible');
}

function ocultarGlobo() {
  if (notaActiva) {
    notaActiva.classList.remove('activa');
    notaActiva.removeAttribute('aria-describedby');
    notaActiva = null;
  }
  globo?.classList.remove('visible');
}

const notaDe = e => e.target instanceof Element ? e.target.closest('.nota[data-nota]') : null;
document.addEventListener('mouseover', e => {
  const chip = notaDe(e);
  if (conCursor.matches && chip && chip !== notaActiva) mostrarGlobo(chip);
});
document.addEventListener('mouseout', e => {
  const chip = notaDe(e);
  if (conCursor.matches && chip && !chip.contains(e.relatedTarget)) ocultarGlobo();
});
document.addEventListener('click', e => {
  const chip = notaDe(e);
  if (!chip) { ocultarGlobo(); return; }
  if (chip === notaActiva && !conCursor.matches) ocultarGlobo();
  else mostrarGlobo(chip);
});
document.addEventListener('focusin', e => { const chip = notaDe(e); if (chip && chip !== notaActiva) mostrarGlobo(chip); });
document.addEventListener('focusout', e => { if (notaDe(e)) ocultarGlobo(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') ocultarGlobo(); });
document.addEventListener('scroll', () => { if (notaActiva) ocultarGlobo(); }, { passive: true, capture: true });
window.addEventListener('resize', () => { if (notaActiva) ocultarGlobo(); });

/** "Inspirado en": el original del dupe. Si está en la tienda, lleva a su página. */
function pintarInspirado(p) {
  const el = document.getElementById('modal-inspirado');
  if (!el) return;
  // Agotado: se queda la tarjeta, sin enlace ni aviso.
  const ins = (p.tipo === 'paquete' || p.tipo === 'accesorio') ? null : resolverInspirado(p, all, { agotado: agotadoEnTienda });
  if (!ins) { el.hidden = true; el.innerHTML = ''; return; }
  const src = imgThumb(ins.imagen);
  const foto = src
    ? `<img src="${escFicha(src)}" alt="" width="100" height="100" loading="lazy" decoding="async">`
    : '<i class="bi bi-droplet"></i>';
  const texto = `<span class="insp-foto">${foto}</span>
    <span class="insp-txt"><small>Inspirado en</small><b>${escFicha(ins.nombre)}</b>${ins.marca ? `<em>${escFicha(ins.marca)}</em>` : ''}</span>`;
  el.innerHTML = ins.producto
    ? `<a class="insp-card" href="${escFicha(linkProducto(ins.producto))}">${texto}<span class="insp-ir">Lo tenemos <i class="bi bi-chevron-right"></i></span></a>`
    : `<div class="insp-card">${texto}</div>`;
  el.hidden = false;
}

/**
 * Botella completa del mismo perfume (completo-decant.js). Si la marcaste en
 * "Todos mis perfumes" (`p.completo`) o tiene ficha ligada a este decant
 * (perfumes_completos.decantId; esa manda), visible y no agotada: "También
 * lo tenemos completo" con su precio. Si no: "¿Lo buscas en botella
 * completa?", que te escribe por WhatsApp. Una consulta por perfume, y se
 * recuerda mientras la página siga abierta.
 */
const completosPorDecant = new Map();
function pintarCompleto(p) {
  const el = document.getElementById('modal-completo');
  if (!el) return;
  if (!p || p.tipo === 'paquete' || p.tipo === 'accesorio') { el.hidden = true; el.innerHTML = ''; return; }
  const preguntar = () => {
    const wa = `https://wa.me/526648162623?text=${encodeURIComponent(mensajeBuscaCompleto(p, perfumeFullURL(p)))}`;
    el.innerHTML = `<a class="completo-pregunta" href="${escFicha(wa)}" target="_blank" rel="noopener">
      <i class="bi bi-question-circle" aria-hidden="true"></i>
      <span>¿Lo buscas en <b>botella completa</b>? <u>Pregunta disponibilidad</u></span>
      <i class="bi bi-whatsapp" aria-hidden="true"></i></a>`;
  };
  const loTenemos = c => {
    const r = resumenCompleto(c);
    el.innerHTML = `<a class="insp-card completo-card" href="perfumes-completos.html?p=${encodeURIComponent(c.id)}">
      <span class="insp-foto completo-icono"><i class="bi bi-box2-heart" aria-hidden="true"></i></span>
      <span class="insp-txt"><small>También lo tenemos completo</small><b>${escFicha(r.titulo)}</b><em>${r.precio ? `<strong>${escFicha(r.precio)}</strong> · ` : ''}${escFicha(r.entrega)}</em></span>
      <span class="insp-ir">Ver <i class="bi bi-chevron-right"></i></span></a>`;
  };
  el.hidden = false;
  const id = p.id;
  if (completosPorDecant.has(id)) {
    const c = completosPorDecant.get(id);
    if (c) loTenemos(c); else preguntar();
    return;
  }
  const marcado = completoDesdeDecant(p);
  if (marcado) loTenemos(marcado); else preguntar();
  getDocs(query(collection(db, 'perfumes_completos'), where('decantId', '==', id)))
    .then(snap => {
      const fichas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      const c = fichas.length ? fichas.find(completoVisible) || null : marcado;
      completosPorDecant.set(id, c);
      if (modalData?.id !== id || c === marcado) return;
      if (c) loTenemos(c); else preguntar();
    })
    .catch(() => completosPorDecant.set(id, marcado));
}

window.toggleCustomPkgItem = (chk, maxSel) => {
  maxSel = requeridos();
  if (chk.checked) {
    if (window.customPackageSelections.length >= maxSel) {
      chk.checked = false;
      showToast(`Solo puedes elegir ${maxSel} perfumes`, 'warning');
      return;
    }
    window.customPackageSelections.push({ id: chk.value, nombre: chk.dataset.name });
  } else {
    window.customPackageSelections = window.customPackageSelections.filter(x => x.id !== chk.value);
  }
  
  const countEl = document.getElementById('custom-pkg-count');
  if (countEl) countEl.textContent = `${window.customPackageSelections.length} / ${maxSel}`;
  
  const maxReached = window.customPackageSelections.length >= maxSel;
  document.querySelectorAll('.custom-pkg-chk').forEach(el => {
    // Los agotados quedan bloqueados siempre: al bajar del máximo se
    // reactivaba todo, y volvían a poder elegirse.
    const agotado = el.dataset.agotado === '1';
    if (!el.checked) el.disabled = maxReached || agotado;
    const lbl = el.closest('label');
    if (lbl && !agotado) lbl.style.opacity = (maxReached && !el.checked) ? '0.5' : '1';
  });
  
  syncModalCartBtn();
};

function syncModalCartBtn() {
  if (!modalData) return;
  const sel     = document.querySelector('.mpill.sel');
  const wrapper = document.getElementById('modal-cart-wrapper');
  const orSpan  = document.querySelector('.modal-or');
  const waBtn   = document.getElementById('modal-btn');
  if (!wrapper) return;
  
  if (agotadoEnTienda(modalData)) {
    const waUrl = `https://wa.me/526648162623?text=${encodeURIComponent('Hola, me interesa saber si tendrán disponibilidad pronto de "' + modalData.nombre + (modalData.marca ? ' · ' + modalData.marca : '') + '"')}`;
    wrapper.innerHTML = `<a href="${waUrl}" target="_blank" class="btn-add-cart" style="background:#25D366; color:#fff; text-decoration:none; display:flex; align-items:center; justify-content:center; gap:8px;"><i class="bi bi-whatsapp"></i> Preguntar disponibilidad</a>`;
    if (orSpan) orSpan.style.display = 'none';
    if (waBtn) waBtn.style.display = 'none';
    return;
  } else {
    if (orSpan) orSpan.style.display = 'flex';
    if (waBtn) waBtn.style.display = 'block';
  }
  
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable) {
    if (window.customPackageSelections.length < (requeridos())) {
      wrapper.innerHTML = `<button class="btn-add-cart" disabled style="opacity:0.5; cursor:not-allowed;"><i class="bi bi-bag-plus"></i> Selecciona ${requeridos()} perfumes${ES_PRODUCTO && ESCRITORIO.matches ? ' abajo' : ''}</button>`;
      return;
    }
  }
  
  if (!sel) {
    wrapper.innerHTML = `<button class="btn-add-cart" onclick="addToCart()"><i class="bi bi-bag-plus"></i> Agregar al pedido</button>`;
    return;
  }
  
  let key = modalData.id + '-' + sel.dataset.size + sufijoPro(!!sel.dataset.pro, window.colorPro);
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable) {
    key += sufijoCustom();
  }
  const qty = getItemQty(cart, key);
  if (qty === 0) {
    wrapper.innerHTML = `<button class="btn-add-cart" onclick="addToCart()"><i class="bi bi-bag-plus"></i> Agregar al pedido</button>`;
  } else if (qty >= MAX_QTY) {
    wrapper.innerHTML = `<div class="modal-qty-controls"><button class="mqty-btn" onclick="modalDecrement()">−</button><span class="mqty-num">${qty}</span><button class="mqty-btn" disabled>+</button></div>`;
  } else {
    wrapper.innerHTML = `<div class="modal-qty-controls"><button class="mqty-btn" onclick="modalDecrement()">−</button><span class="mqty-num">${qty}</span><button class="mqty-btn" onclick="modalIncrement()">+</button></div>`;
  }
}

window.showZoom = (imgUrl) => {
  if (!imgUrl) return;
  let zoomEl = document.getElementById('zoom-overlay');
  if (!zoomEl) {
    zoomEl = document.createElement('div');
    zoomEl.id = 'zoom-overlay';
    zoomEl.style.cssText = 'position:fixed; inset:0; z-index:10000; background:rgba(0,0,0,0.85); backdrop-filter:blur(5px); display:flex; align-items:center; justify-content:center; opacity:0; pointer-events:none; transition:opacity 0.2s; padding:20px;';
    zoomEl.onclick = () => {
      zoomEl.style.opacity = '0';
      const img = document.getElementById('zoom-img');
      if (img) img.style.transform = 'scale(0.9)';
      setTimeout(() => { zoomEl.style.pointerEvents = 'none'; }, 200);
    };
    
    const imgEl = document.createElement('img');
    imgEl.id = 'zoom-img';
    imgEl.style.cssText = 'max-width:100%; max-height:90vh; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.5); transform:scale(0.9); transition:transform 0.2s;';
    zoomEl.appendChild(imgEl);
    
    document.body.appendChild(zoomEl);
  }
  
  const imgEl = document.getElementById('zoom-img');
  imgEl.src = imgModal(imgUrl);
  
  zoomEl.style.pointerEvents = 'all';
  setTimeout(() => {
    zoomEl.style.opacity = '1';
    imgEl.style.transform = 'scale(1)';
  }, 10);
};

window.modalIncrement = () => {
  if (!modalData) return;
  const sel = document.querySelector('.mpill.sel');
  if (!sel) return;
  checkCartTTL();
  let key = modalData.id + '-' + sel.dataset.size + sufijoPro(!!sel.dataset.pro, window.colorPro);
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable && window.customPackageSelections) {
    key += sufijoCustom();
  }
  const idx = cart.findIndex(i => i.key === key);
  if (idx === -1) return;
  if (cart[idx].qty >= MAX_QTY) { showToast(`Máximo ${MAX_QTY} unidades`); return; }
  const { cart: newCart } = addItem(cart, cart[idx]);
  cart = newCart;
  persistCart(); syncModalCartBtn(); updateCartBadge(); patchGridBadges();
};

window.modalDecrement = () => {
  if (!modalData) return;
  const sel = document.querySelector('.mpill.sel');
  if (!sel) return;
  checkCartTTL();
  let key = modalData.id + '-' + sel.dataset.size + sufijoPro(!!sel.dataset.pro, window.colorPro);
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable && window.customPackageSelections) {
    key += sufijoCustom();
  }
  const item = cart.find(i => i.key === key);
  if (!item) return;
  if (item.qty === 1) {
    const prev = [...cart], label = `${item.nombre} ${item.size}ml eliminado`;
    cart = removeItem(cart, key); persistCart(); pushUndo(prev, label);
  } else { cart = decrementItem(cart, key); persistCart(); }
  syncModalCartBtn(); updateCartBadge(); patchGridBadges();
};

window.selPill = btn => {
  document.getElementById('modal-pills')?.classList.remove('falta');
  document.querySelectorAll('.mpill').forEach(b => b.classList.remove('sel'));
  btn.classList.add('sel'); actualizarPanelPro(); syncModalCartBtn();
};

/** Con una presentación PRO elegida aparecen los colores. */
function actualizarPanelPro() {
  const panel = document.getElementById('pro-colores');
  if (!panel) return;
  const sel = document.querySelector('.mpill.sel');
  const esPro = !!(sel && sel.dataset.pro);
  panel.hidden = !esPro;
  if (!esPro) return;
  // Solo los colores que hay en ese tamaño; si el elegido se acabó, el primero que haya.
  const colores = coloresDe(disp, sel.dataset.size);
  window.colorPro = colorParaTalla(disp, sel.dataset.size, window.colorPro);
  panel.innerHTML = `<div class="pro-colores-titulo">Color de tu PRO: <strong>${(colores.find(c => c.id === window.colorPro) || colores[0] || { nombre: '' }).nombre}</strong></div>
    <div class="pro-colores-lista" role="radiogroup" aria-label="Color del PRO">
      ${colores.map(c => `<button type="button" class="pro-color${c.id === window.colorPro ? ' sel' : ''}" role="radio" aria-checked="${c.id === window.colorPro}" aria-label="${c.nombre}" title="${c.nombre}" style="--c:${c.hex}" onclick="elegirColorPro('${c.id}')"></button>`).join('')}
    </div>`;
}

window.elegirColorPro = id => {
  window.colorPro = id;
  actualizarPanelPro();
  syncModalCartBtn();
};

window.abrirInfoPro = () => document.getElementById('pro-sheet')?.classList.add('open');
window.cerrarInfoPro = () => document.getElementById('pro-sheet')?.classList.remove('open');

function doCloseModal() {
  if (ES_PRODUCTO) { window.volverAlCatalogo(); return; }
  const ov = document.getElementById('modal');
  if (!ov.classList.contains('open') && !modalData) return;  // nada que cerrar
  ov.classList.remove('open');
  document.body.style.overflow = '';
  modalData = null;
  resetMetaTags();
  if (!getSlugFromHash()) return;
  if (fichaEnHistorial) {
    // Se abrió desde el catálogo: regresar la entrada que se agregó. Antes se
    // apilaba otra y "atrás" volvía a abrir la misma ficha.
    fichaEnHistorial = false;
    history.back();
  } else {
    // Llegó por un link compartido: quitar el hash sin sumar entradas.
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

window.closeModal = e => {
  if (e && e.target !== document.getElementById('modal')) return;
  doCloseModal();
};
window.doCloseModal = doCloseModal;

document.addEventListener('keydown', e => {
  if (ES_PRODUCTO) { if (e.key === 'Escape') window.cerrarInfoPro(); return; }
  if (e.key === 'Escape' && document.getElementById('modal')?.classList.contains('open')) doCloseModal();
});

window.pedirModal = () => {
  if (!modalData) return;
  const sel = document.querySelector('.mpill.sel');
  const url = perfumeFullURL(modalData);
  const marcaStr = modalData.tipo === 'paquete' ? 'Combos Fitoscents' : (modalData.marca || '');
  const title = marcaStr ? `*${marcaStr} - ${modalData.nombre}*` : `*${modalData.nombre}*`;
  
  let extra = '';
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable && (window.customPackageSelections || []).length) {
    extra = `\nPerfumes: ${window.customPackageSelections.map(x => x.nombre).join(', ')}`;
  }
  if (esTruco()) extra += '\n+1 sorpresa de Fito';
  if (modalData.esSorpresa) extra += '\nPerfume sorpresa: Fito lo elige al preparar el pedido';
  const tamano = sel && sel.dataset.pro
    ? etiquetaTalla({ size: sel.dataset.size, pro: true, color: window.colorPro })
    : (sel ? `${sel.dataset.size}${modalData.tipo === 'paquete' ? '' : 'ml'}` : '');
  const msg = sel
    ? `Hola! Me interesa:\n${title}\nTamaño: ${tamano}\nPrecio: $${sel.dataset.price} MXN${extra}\n${url}`
    : `Hola! Me interesa:\n${title}${extra}\n${url}`;
  window.open(`https://wa.me/526648162623?text=${encodeURIComponent(msg)}`, '_blank');
};

// ── CARRITO ───────────────────────────────────────────────
/**
 * Agotado para la tienda: el perfume mismo, o un combo FIJO al que le falta
 * alguno de sus perfumes (agotado o archivado). Antes solo se miraba el estado
 * del combo, que los combos no tienen: se podía pedir uno incompleto.
 * Los personalizables se validan al elegir sus perfumes.
 */
function agotadoEnTienda(p) {
  if (!p) return true;
  if (p.estadoStock === 'agotado') return true;
  // Sorpresa: se puede vender mientras quede al menos un perfume del caldero.
  if (p.tipo === 'paquete' && p.esSorpresa) return !sorpresaDisponible(resolverItemsPaquete(p.items || [], all));
  if (p.tipo === 'paquete' && !p.esPersonalizable && (p.items || []).length) {
    const items = resolverItemsPaquete(p.items, all);
    return !paqueteArmable(items, items.length);
  }
  return false;
}

window.addToCart = () => {
  if (!modalData) return;
  if (agotadoEnTienda(modalData)) { showToast('Este producto no está disponible por ahora', 'warning'); return; }
  const sel = document.querySelector('.mpill.sel');
  if (!sel) { pedirTalla(); return; }
  checkCartTTL();
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable) {
    if (window.customPackageSelections.length < (requeridos())) {
      showToast(`Selecciona ${requeridos()} perfumes primero`, 'warning');
      return;
    }
    // Última verificación contra el stock vivo: la selección pudo quedarse
    // vieja si el modal llevaba rato abierto.
    const agotados = resolverItemsPaquete(window.customPackageSelections, all).filter(i => i.agotado);
    if (agotados.length) {
      showToast(`${agotados[0].nombre} se agotó, elige otro`, 'warning');
      openModal(modalData.id);
      return;
    }
  }

  let key = modalData.id + '-' + sel.dataset.size + sufijoPro(!!sel.dataset.pro, window.colorPro);
  let customItems = null;
  if (modalData.tipo === 'paquete' && modalData.esPersonalizable) {
    key += sufijoCustom();
    customItems = [...window.customPackageSelections];
  }

  const item = {
    key:    key,
    id:     modalData.id,
    nombre: modalData.nombre,
    marca:  modalData.tipo === 'paquete' ? 'Combos Fitoscents' : (modalData.marca  || ''),
    // ─ imgCart: 80x80 para el drawer, mínimo peso ─
    imagen: imgCart(modalData.imagen) || '',
    size:   sel.dataset.size,
    pro:    !!sel.dataset.pro,
    color:  sel.dataset.pro ? window.colorPro : null,
    price:  +sel.dataset.price,
    qty:    1,
    customItems: customItems,
    sorpresa: esTruco(),
    // Para el precio de la Calaverita (sorpresa.js): una a precioExtra por paquete de su temporada.
    esPaquete: modalData.tipo === 'paquete',
    esSorpresa: !!modalData.esSorpresa,
    temporada: modalData.temporada || null,
    precioExtra: Number(modalData.precioExtra) || 0
  };
  const { cart: newCart, added, reason } = addItem(cart, item);
  if (!added) { if (reason === 'max_qty') showToast(`Máximo ${MAX_QTY} unidades por talla`); return; }
  cart = newCart; persistCart();
  showToast(`✓ ${modalData.nombre} ${sel.dataset.size}ml agregado`, pistaDescuento(item));
  syncModalCartBtn(); updateCartBadge(); patchGridBadges();
};

// ── Compra rápida desde la tarjeta (compra-rapida.js) ──────────────
// La tarjeta ya no lista precios: "Desde $X ▾" (o la bolsita de la foto)
// despliega los tamaños, y tocar uno LO AGREGA a la bolsa. Antes había que
// elegirlo y luego tocar la bolsita: en el celular la gente elegía el tamaño,
// creía que ya estaba y se iba sin él. El PRO pide color: tocar el color lo agrega.
const elegidos = new Map();   // id → { opId, color }: solo el PRO a medio elegir
let pop = null, popCard = null;

function rapidas(p) {
  return opcionesRapidas(p, { permitida: k => tallaALaVenta(p, k), agotado: agotadoEnTienda(p), proExtra: window.proExtra, hayColor: hayColorPro });
}

/** Lo elegido en la tarjeta, completo (el PRO con color), o null. Con una sola opción, esa. */
function eleccionDe(p, ops = rapidas(p)) {
  const e = elegidos.get(p.id);
  const op = e ? ops.find(o => o.id === e.opId) : (ops.length === 1 ? ops[0] : null);
  const color = e ? e.color : null;
  return op && eleccionCompleta(op, color) ? { op, color } : null;
}

function textoElige(p, ops = rapidas(p)) {
  const el = eleccionDe(p, ops);
  if (!el) return `<span class="ce-txt">Desde <b>$${precioDesde(ops)}</b></span>`;
  const c = el.op.pro && COLORES_PRO.find(x => x.id === el.color);
  return `<span class="ce-txt">${c ? `<i class="ce-color" style="background:${c.hex}"></i>` : ''}${escFicha(el.op.size)}ml${el.op.pro ? ' <b class="pro-tag">PRO</b>' : ''} · <b>$${el.op.price}</b></span>`;
}

function botonElige(p) {
  return `<button type="button" class="card-elige${eleccionDe(p) ? ' elegido' : ''}" aria-haspopup="listbox" aria-expanded="false"
    aria-label="Elegir tamaño de ${escFicha(p.nombre)}">${textoElige(p)}<i class="bi bi-chevron-down"></i></button>`;
}

/** Repinta la pestaña y la bolsita de una tarjeta tras elegir. */
function refrescarTarjeta(card, p) {
  const listo = !!eleccionDe(p);
  const trig = card.querySelector('.card-elige');
  if (trig) { trig.innerHTML = `${textoElige(p)}<i class="bi bi-chevron-down"></i>`; trig.classList.toggle('elegido', listo); }
  const b = card.querySelector('.card-quick');
  if (b) {
    b.classList.toggle('activa', listo);
    if (listo) { b.classList.remove('avisa'); void b.offsetWidth; b.classList.add('avisa'); }
  }
}

function cerrarElige() {
  if (!pop) return;
  pop.remove(); pop = null;
  popCard?.querySelector('.card-elige')?.setAttribute('aria-expanded', 'false');
  popCard = null;
}

function abrirElige(card, p) {
  cerrarElige();
  const ops = rapidas(p);
  const e = elegidos.get(p.id) || {};
  // Cuántos de ese tamaño ya van en la bolsa (los PRO de cualquier color).
  const enBolsa = o => cart.filter(i => i.id === p.id && !i.customItems && String(i.size) === String(o.size) && !!i.pro === !!o.pro)
    .reduce((s, i) => s + (i.qty || 1), 0);
  const fila = o => {
    const n = enBolsa(o);
    return `<button type="button" role="option" class="ep-op${e.opId === o.id ? ' sel' : ''}" data-op="${escFicha(o.id)}" aria-selected="${e.opId === o.id}"
      aria-label="Agregar ${escFicha(o.size)} ml${o.pro ? ' PRO' : ''} por $${o.price}${n ? `, ya llevas ${n}` : ''}">
      <span class="ep-ml">${escFicha(o.size)} ml${o.pro ? ' <b class="pro-tag">PRO</b>' : ''}${n ? `<span class="ep-llevas">×${n}</span>` : ''}</span>
      <span>${o.ahorro > 0 ? `<span class="ep-ahorro">Ahorras $${o.ahorro}</span>` : ''}</span>
      <b class="ep-precio">$${o.price}</b>
      <span class="ep-mas" aria-hidden="true"><i class="bi ${o.pro ? 'bi-palette' : 'bi-bag-plus'}"></i></span></button>`;
  };
  const normales = ops.filter(o => !o.pro), pros = ops.filter(o => o.pro);
  const proElegido = pros.some(o => o.id === e.opId);
  // Los colores del tamaño PRO elegido (cambian si cambias de 5 a 10 ml).
  const swatches = (talla, sel) => coloresDe(disp, talla).map(c => `<button type="button" class="ep-color${sel === c.id ? ' sel' : ''}" data-color="${c.id}" style="--c:${c.hex}" title="${c.nombre}" aria-label="${c.nombre}"></button>`).join('');
  const tallaPro = (pros.find(o => o.id === e.opId) || pros[0] || {}).size;
  pop = document.createElement('div');
  pop.className = 'elige-pop';
  pop.setAttribute('role', 'listbox');
  pop.setAttribute('aria-label', `Tamaños de ${p.nombre}`);
  pop.innerHTML = `<div class="ep-head"><span>Toca un tamaño para agregarlo</span><button type="button" class="ep-x" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button></div>
    ${normales.map(fila).join('')}
    ${pros.length ? `<div class="ep-sep"><b class="pro-tag">PRO</b> Envase reforzado de aluminio, ideal para viaje</div>
      ${pros.map(fila).join('')}
      <div class="ep-colores"${proElegido ? '' : ' hidden'}><span>Elige el color</span>
        <div class="ep-swatches">${swatches(tallaPro, e.color)}</div></div>` : ''}`;
  document.body.appendChild(pop);
  popCard = card;
  card.querySelector('.card-elige')?.setAttribute('aria-expanded', 'true');
  colocarElige();

  pop.addEventListener('click', ev => {
    const el = ev.target instanceof Element ? ev.target : null;
    if (!el) return;
    if (el.closest('.ep-x')) { cerrarElige(); return; }
    const opEl = el.closest('.ep-op');
    if (opEl) {
      // Ya se agregó y el menú está por cerrarse: un segundo toque rápido no suma otro.
      if (pop.classList.contains('agregando')) return;
      const op = ops.find(o => o.id === opEl.dataset.op);
      if (!op) return;
      const previo = elegidos.get(p.id);
      // El color de antes se queda solo si también hay en este tamaño.
      const colorPrevio = op.pro && previo && previo.color && coloresDe(disp, op.size).some(c => c.id === previo.color) ? previo.color : null;
      if (!op.pro) {
        // Se agrega de una vez; el renglón brilla un momento antes de cerrar.
        if (!agregarRapido(p, op, null)) return;
        elegidos.delete(p.id);
        pop.classList.add('agregando');
        opEl.classList.add('agregado');
        setTimeout(() => { if (popCard === card) cerrarElige(); }, 260);
        refrescarTarjeta(card, p);
        confirmarRapida(card);
        return;
      }
      elegidos.set(p.id, { opId: op.id, color: colorPrevio });
      // PRO: falta el color; el menú se queda abierto con los colores.
      pop.querySelectorAll('.ep-op').forEach(b => { b.classList.toggle('sel', b === opEl); b.setAttribute('aria-selected', b === opEl); });
      pop.querySelector('.ep-swatches').innerHTML = swatches(op.size, colorPrevio);
      pop.querySelector('.ep-colores').hidden = false;
      refrescarTarjeta(card, p);
      colocarElige();
      return;
    }
    const colorEl = el.closest('.ep-color');
    if (colorEl) {
      const actual = elegidos.get(p.id);
      if (!actual) return;
      const op = ops.find(o => o.id === actual.opId);
      window.colorPro = colorEl.dataset.color;
      elegidos.delete(p.id);
      cerrarElige();
      if (op && agregarRapido(p, op, colorEl.dataset.color)) confirmarRapida(card);
      refrescarTarjeta(card, p);
    }
  });
}

/**
 * Lo que de verdad se ve: con el teclado del celular abierto, la parte visible
 * (visualViewport) es más chica que la ventana.
 */
function vistaVisible() {
  const vv = window.visualViewport;
  return vv
    ? { top: vv.offsetTop, bottom: vv.offsetTop + vv.height }
    : { top: 0, bottom: window.innerHeight };
}

/** Debajo de la pestaña si cabe, si no arriba; nunca fuera de lo que se ve. */
function colocarElige() {
  if (!pop || !popCard) return;
  const trig = popCard.querySelector('.card-elige');
  if (!trig) { cerrarElige(); return; }
  const v = vistaVisible();
  const r = trig.getBoundingClientRect(), rc = popCard.getBoundingClientRect();
  const ancho = Math.min(Math.max(rc.width, 260), window.innerWidth - 20);
  pop.style.width = `${ancho}px`;
  pop.style.left = `${Math.min(Math.max(10, rc.left + (rc.width - ancho) / 2), window.innerWidth - ancho - 10)}px`;
  // Del lado donde cabe; si no cabe en ninguno, del que tenga más espacio y
  // con desplazamiento adentro (sin tapar la propia pestaña).
  pop.style.maxHeight = '';
  const alto = pop.offsetHeight;
  const espacioAbajo = v.bottom - r.bottom - 16, espacioArriba = r.top - v.top - 16;
  const abajo = alto <= espacioAbajo || (alto > espacioArriba && espacioAbajo >= espacioArriba);
  const cabe = Math.min(alto, abajo ? espacioAbajo : espacioArriba);
  pop.style.maxHeight = `${Math.max(160, cabe)}px`;
  pop.style.top = `${abajo ? r.bottom + 6 : Math.max(v.top + 10, r.top - cabe - 6)}px`;
  pop.classList.toggle('arriba', !abajo);
}

function agregarRapido(p, op, color) {
  if (agotadoEnTienda(p)) { showToast('Este producto no está disponible por ahora'); return false; }
  checkCartTTL();
  const item = itemRapido(p, op, color, imgCart(p.imagen) || '');
  const { cart: nuevo, added, reason } = addItem(cart, item);
  if (!added) { if (reason === 'max_qty') showToast(`Máximo ${MAX_QTY} unidades por talla`); return false; }
  cart = nuevo; persistCart();
  showToast(`✓ ${p.nombre} ${etiquetaTalla(item)} agregado`, pistaDescuento(item));
  updateCartBadge(); patchGridBadges();
  if (modalData?.id === p.id) syncModalCartBtn();
  return true;
}

/** La bolsita se vuelve ✓ un momento: quedó en tu pedido. */
function confirmarRapida(card) {
  const b = card.querySelector('.card-quick');
  if (!b) return;
  b.classList.remove('listo', 'avisa'); void b.offsetWidth; b.classList.add('listo');
  b.innerHTML = '<i class="bi bi-check-lg"></i>';
  clearTimeout(b._listo);
  b._listo = setTimeout(() => { b.classList.remove('listo'); b.innerHTML = '<i class="bi bi-bag-plus"></i>'; }, 1500);
}

// En captura: antes de que el link de la tarjeta navegue.
document.addEventListener('click', e => {
  const el = e.target instanceof Element ? e.target : null;
  if (pop && el && pop.contains(el)) return;   // lo maneja el menú
  const card = el && el.closest('.pcard[data-id]');
  const trig = el && el.closest('.card-elige');
  const bolsa = el && el.closest('.card-quick');
  if (!trig && !bolsa) {
    // Con el menú abierto, el primer toque fuera solo lo cierra (no te saca a la ficha).
    if (pop) { if (card) { e.preventDefault(); e.stopPropagation(); } cerrarElige(); }
    return;
  }
  e.preventDefault(); e.stopPropagation();
  const p = card && all.find(x => x.id === card.dataset.id);
  if (!p) return;
  if (trig) { if (popCard === card) cerrarElige(); else abrirElige(card, p); return; }
  const el2 = eleccionDe(p);
  if (!el2) { abrirElige(card, p); return; }
  cerrarElige();
  if (agregarRapido(p, el2.op, el2.color)) confirmarRapida(card);
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarElige(); });

// La búsqueda se suelta al terminar de escribir. Antes se le guardaba el foco al
// tocar "Desde" o un tamaño: si ya habías bajado el teclado, volvía a salir y la
// página brincaba hasta la caja. El menú ya se acomoda solo si cambia el alto.
cuidarTeclado('#q, .bq-input');

// Al bajar el teclado o desplazarte, el menú sigue a su tarjeta; se cierra
// solo si la tarjeta sale de la pantalla.
function reacomodarElige() {
  if (!pop || !popCard) return;
  const trig = popCard.querySelector('.card-elige');
  const r = trig && trig.getBoundingClientRect();
  const v = vistaVisible();
  if (!r || r.bottom < v.top || r.top > v.bottom) { cerrarElige(); return; }
  colocarElige();
}
document.addEventListener('scroll', e => { if (pop && !(e.target instanceof Node && pop.contains(e.target))) reacomodarElige(); }, { passive: true, capture: true });
window.addEventListener('resize', reacomodarElige);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', reacomodarElige);
  window.visualViewport.addEventListener('scroll', reacomodarElige);
}

window.incrementCartItem = key => {
  checkCartTTL();
  const idx = cart.findIndex(i => i.key === key);
  if (idx === -1) return;
  if (cart[idx].qty >= MAX_QTY) { showToast(`Máximo ${MAX_QTY} unidades por talla`); return; }
  const { cart: newCart } = addItem(cart, cart[idx]);
  cart = newCart; persistCart();
  const newQty  = cart.find(i => i.key === key).qty;
  const qtyEl   = document.querySelector(`.cart-qty-num[data-key="${key}"]`);
  const plusBtn = document.querySelector(`.cart-qty-btn[data-inc="${key}"]`);
  if (qtyEl)   qtyEl.textContent = newQty;
  if (plusBtn) plusBtn.disabled  = (newQty >= MAX_QTY);
  _updateDecBtn(key, newQty);
  updateCartBadge(); patchGridBadges(); refrescarPreciosSorpresa();
  if (modalData?.id === cart.find(i => i.key === key)?.id) syncModalCartBtn();
};

/** Con una sorpresa en el carrito, cambiar cantidades mueve qué pieza va a precio
 *  de extra: se redibuja el cajón (sin saltar arriba) para que el precio cuadre. */
function refrescarPreciosSorpresa() {
  if (!cart.some(i => i.esSorpresa)) return;
  const body = document.querySelector('.cart-body');
  const y = body ? body.scrollTop : 0;
  renderCartDrawer();
  if (body) body.scrollTop = y;
}

window.decrementCartItem = key => {
  checkCartTTL();
  const item = cart.find(i => i.key === key);
  if (!item) return;
  if (item.qty === 1) {
    const prev = [...cart], label = `${item.nombre} ${item.size}ml eliminado`;
    cart = removeItem(cart, key); persistCart(); pushUndo(prev, label);
    updateCartBadge(); renderCartDrawer(); patchGridBadges();
    if (modalData) syncModalCartBtn(); return;
  }
  cart = decrementItem(cart, key); persistCart();
  const updated = cart.find(i => i.key === key);
  if (!updated) { renderCartDrawer(); }
  else {
    const qtyEl   = document.querySelector(`.cart-qty-num[data-key="${key}"]`);
    const plusBtn = document.querySelector(`.cart-qty-btn[data-inc="${key}"]`);
    if (qtyEl)   qtyEl.textContent = updated.qty;
    if (plusBtn) plusBtn.disabled  = (updated.qty >= MAX_QTY);
    _updateDecBtn(key, updated.qty);
  }
  updateCartBadge(); patchGridBadges(); refrescarPreciosSorpresa();
  if (modalData) syncModalCartBtn();
};

function _updateDecBtn(key, qty) {
  const decBtn = document.querySelector(`.cart-qty-btn[data-dec="${key}"]`);
  if (!decBtn) return;
  if (qty === 1) {
    decBtn.classList.add('is-trash'); decBtn.innerHTML = '<i class="bi bi-trash"></i>';
    decBtn.setAttribute('aria-label', 'Eliminar item');
  } else {
    decBtn.classList.remove('is-trash'); decBtn.innerHTML = '−';
    decBtn.setAttribute('aria-label', 'Quitar uno');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const cartList = document.getElementById('cart-list');
  if (cartList) {
    cartList.addEventListener('click', e => {
      const incBtn = e.target.closest('.cart-qty-btn[data-inc]');
      if (incBtn) { incrementCartItem(incBtn.dataset.inc); return; }
      const decBtn = e.target.closest('.cart-qty-btn[data-dec]');
      if (decBtn) { decrementCartItem(decBtn.dataset.dec); return; }
    });
  }
});

window.clearCart = () => {
  if (!cart.length) return;
  const prev  = [...cart];
  const label = `Pedido limpiado (${prev.length} item${prev.length > 1 ? 's' : ''})`;
  cart = pureCleart(); clearSavedCart();
  updateCartBadge(); renderCartDrawer(); patchGridBadges();
  if (modalData) syncModalCartBtn();
  pushUndo(prev, label);
};

window.closeCart = () => {
  document.getElementById('cart-drawer').classList.remove('open');
  document.getElementById('cart-overlay').classList.remove('open');
  document.body.classList.remove('cart-open');
  document.body.style.overflow = '';
};

window.toggleCart = () => {
  const drawer = document.getElementById('cart-drawer');
  if (drawer.classList.contains('open')) { closeCart(); return; }
  drawer.classList.add('open');
  document.getElementById('cart-overlay').classList.add('open');
  document.body.classList.add('cart-open');
  document.body.style.overflow = 'hidden';
  renovarPedido();
  renderCartDrawer();
};

/**
 * Total de la bolsa ya con el descuento por cantidad, su desglose y el
 * empujón ("Agrega 1 decant más y te descontamos 5%"). Las piezas se crean
 * aquí para no duplicar el marcado en index.html y producto.html.
 */
function pintarTotales() {
  const subtotal = calcTotal(cart);
  const d = descuentoActual();
  const totalEl = document.getElementById('cart-total');
  if (totalEl) totalEl.textContent = '$' + totalConDescuento(subtotal, d) + ' MXN';
  const foot = document.getElementById('cart-footer');
  const filaTotal = foot && foot.querySelector('.cart-total-row');
  if (!filaTotal) return;
  let promo = document.getElementById('cart-promo');
  if (!promo) {
    promo = document.createElement('div');
    promo.id = 'cart-promo';
    foot.insertBefore(promo, foot.firstChild);
  }
  let desglose = document.getElementById('cart-desglose');
  if (!desglose) {
    desglose = document.createElement('div');
    desglose.id = 'cart-desglose';
    foot.insertBefore(desglose, filaTotal);
  }
  const m = cart.length ? mensajeDescuento(d) : null;
  promo.innerHTML = m ? `<div class="cart-promo${m.logrado ? ' logrado' : ''}">
      <div class="cp-txt"><i class="bi ${m.logrado ? 'bi-stars' : 'bi-tag'}" aria-hidden="true"></i><span>${m.texto}</span></div>
      <div class="cp-barra" aria-hidden="true"><span style="width:${Math.round(m.avance * 100)}%"></span></div>
    </div>` : '';
  desglose.innerHTML = d.monto ? `
    <div class="cart-sub-row"><span>Subtotal</span><span>$${subtotal} MXN</span></div>
    <div class="cart-sub-row desc"><span>Descuento ${d.pct}% por ${d.piezas} decants</span><span>−$${d.monto} MXN</span></div>` : '';
}

/** Lo que se suma al aviso de "agregado": subiste de nivel, o te falta poco. */
function pistaDescuento(item) {
  const d = descuentoActual();
  // Solo cuando lo que se agregó cuenta para el descuento (no un paquete).
  if (!d.activo || !item || item.esPaquete || !d.niveles.length) return '';
  if (d.nivel && d.piezas === d.nivel.piezas) return `¡Ya tienes ${d.pct}% de descuento!`;
  if (d.siguiente && d.siguiente.faltan <= 2 && d.piezas > 0) {
    return `${d.siguiente.faltan} más y te descontamos ${d.siguiente.pct}%`;
  }
  return '';
}

/** "Llévate 3 decants −5% · 5 −7% · 10 −10%" debajo de los tamaños (solo decants). */
function pintarPromoFicha(p) {
  const pills = document.getElementById('modal-pills');
  if (!pills) return;
  let el = document.getElementById('promo-ficha');
  if (!el) {
    el = document.createElement('div');
    el.id = 'promo-ficha';
    el.className = 'promo-ficha';
    const tras = document.getElementById('pro-colores') || pills;
    tras.after(el);
  }
  const txt = p && p.tipo !== 'paquete' && p.tipo !== 'accesorio' && !p.isAccesorio ? resumenNiveles(confDescuento) : '';
  el.hidden = !txt;
  el.innerHTML = txt ? `<i class="bi bi-tag" aria-hidden="true"></i> Llévate varios: ${txt}` : '';
}

function updateCartBadge() {
  const badge    = document.getElementById('cart-badge');
  const fabBadge = document.getElementById('cart-badge-fab');
  const fab      = document.getElementById('cart-fab');
  const units    = totalUnits(cart);
  [badge, fabBadge].forEach(b => { if (!b) return; b.textContent = units; b.style.display = units > 0 ? 'flex' : 'none'; });
  if (fab) fab.classList.toggle('has-items', units > 0);
  pintarTotales();
}

function renderCartDrawer() {
  const list  = document.getElementById('cart-list');
  const empty = document.getElementById('cart-empty');
  const foot  = document.getElementById('cart-footer');
  const body  = document.querySelector('.cart-body');
  if (!list) return;
  if (!cart.length) {
    list.innerHTML = ''; if (empty) empty.style.display = 'flex'; if (foot) foot.style.display = 'none'; return;
  }
  if (empty) empty.style.display = 'none'; if (foot) foot.style.display = 'flex';
  // Nota: item.imagen ya guarda la URL con transformación imgCart (80x80) aplicada al agregar
  const { renglones } = preciosDelCarrito(cart);
  list.innerHTML = cart.map((item, n) => {
    const r = renglones[n];
    const precio = r.conExtra === r.qty
      ? `<del class="cart-precio-antes">$${r.normal}</del> <strong class="cart-precio-extra">$${r.extra}</strong> <span class="cart-nota-extra">precio con paquete</span>`
      : `<strong>$${item.price}</strong>`;
    return `
    <div class="cart-item" data-key="${item.key}">
      <div class="cart-item-img">
        ${item.imagen ? `<img src="${imgCart(item.imagen)}" alt="${item.nombre}" loading="lazy" width="80" height="80" decoding="async">` : '<div class="cart-item-no-img"><i class="bi bi-droplet"></i></div>'}
      </div>
      <div class="cart-item-info">
        <div class="cart-item-marca">${item.marca}</div>
        <div class="cart-item-nombre">${item.nombre}</div>
        <div class="cart-item-size">${item.pro ? etiquetaTalla(item) : `${item.size}ml`} — ${precio}</div>
        ${r.conExtra && r.conExtra < r.qty ? `<div class="cart-item-extra">${desgloseSorpresa(r)}</div>` : ''}
        ${item.esSorpresa ? '<div class="cart-item-caldero"><i class="bi bi-question-diamond"></i> Perfume sorpresa: lo elige Fito</div>' : ''}
        ${item.customItems ? `<div style="font-size:10px; color:var(--text-faint); margin-top:2px;">[${item.customItems.map(c=>c.nombre).join(', ')}]</div>` : ''}
        ${item.sorpresa ? '<div class="cart-item-sorpresa"><i class="bi bi-magic"></i> +1 sorpresa de Fito</div>' : ''}
      </div>
      <div class="cart-item-controls">
        <button class="cart-qty-btn ${item.qty === 1 ? 'is-trash' : ''}" data-dec="${item.key}" aria-label="${item.qty === 1 ? 'Eliminar item' : 'Quitar uno'}">
          ${item.qty === 1 ? '<i class="bi bi-trash"></i>' : '−'}
        </button>
        <span class="cart-qty-num" data-key="${item.key}">${item.qty}</span>
        <button class="cart-qty-btn" data-inc="${item.key}" aria-label="Agregar uno" ${item.qty >= MAX_QTY ? 'disabled' : ''}>+</button>
      </div>
    </div>`;
  }).join('');
  pintarTotales();
  if (body) body.scrollTop = 0;
}

window.sendCartWA = () => {
  if (checkCartTTL()) return;
  const url = buildWhatsAppURL(cart, '526648162623', descuentoActual());
  if (!url) return;
  const w = window.open(url, '_blank');
  // Solo se borra el pedido si WhatsApp sí se abrió: con un bloqueador de
  // ventanas window.open devuelve null y antes el cliente perdía su pedido.
  if (!w) { showToast('No se pudo abrir WhatsApp. Revisa que tu navegador permita ventanas.'); return; }
  clearSavedCart();
  cart = [];
  updateCartBadge();
  patchGridBadges();
};

/** Precio vigente de una talla (o 0 si ya no se vende), igual que en la ficha. */
function precioActualDeTalla(p, size) {
  const pr = p.precios || (p.ml && p.precio ? { [p.ml]: p.precio } : {});
  const k = String(size).replace(/^Paquete\s+/, '');
  if (p.tipo !== 'paquete' && !tallaEncendida(disp, k)) return 0;
  return +pr[k] || 0;
}

/** "Agregar" sin tamaño: contorno rojo, aviso y, si no se ven, los lleva a la pantalla. */
function pedirTalla() {
  showToast('Selecciona un tamaño');
  const pills = document.getElementById('modal-pills');
  if (!pills) return;
  pills.classList.remove('falta');
  void pills.offsetWidth;   // para que el jalón se repita en cada toque
  pills.classList.add('falta');
  // Arriba tapan el encabezado y la barra de volver; abajo, la barra de comprar.
  const r = pills.getBoundingClientRect();
  if (r.top < 120 || r.bottom > window.innerHeight - 90) pills.scrollIntoView({ behavior: 'smooth', block: 'center' });
  clearTimeout(pills._falta);
  pills._falta = setTimeout(() => pills.classList.remove('falta'), 2800);
}

/** Aviso abajo; `extra` va en un segundo renglón dorado (la pista del descuento). */
function showToast(msg, extra = '') {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  if (extra) {
    const e = document.createElement('span');
    e.className = 'toast-extra';
    e.textContent = extra;
    t.appendChild(e);
  }
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2800);
}

load();

// Los links compartidos (#/perfumes/...) ahora redirigen a producto.html (arriba).
