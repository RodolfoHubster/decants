import { auth, signOut, db, doc, getDoc, setDoc } from '../assets/js/firebase-config.js';
// Punto de entrada común del panel: todas las vistas cargan este módulo,
// así el agrupado de filtros en móvil llega a todas sin tocar cada página.
import { initFiltrosAdmin } from '../assets/js/admin-filtros.js';
import { iniciarCanasta } from '../assets/js/canasta-panel.js';
// Esqueletos de carga: los pinta arranque-panel.js, que cada página carga antes
// de su módulo (sin esperar a Firebase). Se importa aquí también por si alguna
// página no trae su etiqueta; es el mismo módulo, corre una sola vez.
import '../assets/js/arranque-panel.js';

auth.onAuthStateChanged(user => {
  if (!user) return;
  // Este navegador es del dueño: la tienda no cuenta sus visitas ni sus clics.
  try { localStorage.setItem('fs_dueno', '1'); } catch (e) { /* sin storage */ }
  sincronizarConfigTienda();
});

/**
 * La tienda lee config/tienda (público) y ya no config/costosOperativos, que
 * tiene tus costos. Una vez por sesión se copia ahí el único dato que necesita.
 */
async function sincronizarConfigTienda() {
  try {
    if (sessionStorage.getItem('fs_tienda_sync2')) return;
    const [costos, tienda] = await Promise.all([
      getDoc(doc(db, 'config', 'costosOperativos')),
      getDoc(doc(db, 'config', 'tienda'))
    ]);
    const c = costos.exists() ? costos.data() : {};
    const disable2ml = !!c.disable2ml;
    // Lo que cobra el PRO (decant reforzado) también es público: lo muestra la tienda.
    const reforzadaVenta = Number(c.reforzadaVenta) || 0;
    const t = tienda.exists() ? tienda.data() : {};
    if (!tienda.exists() || !!t.disable2ml !== disable2ml || Number(t.reforzadaVenta || 0) !== reforzadaVenta) {
      await setDoc(doc(db, 'config', 'tienda'), { disable2ml, reforzadaVenta }, { merge: true });
    }
    sessionStorage.setItem('fs_tienda_sync2', '1');
  } catch (e) { console.warn('No se pudo sincronizar config/tienda', e); }
}

export function renderSidebar(active) {
  const wrap = document.getElementById('sidebar-wrap');
  if (!wrap) return;

  const savedGroups = JSON.parse(localStorage.getItem('sidebarGroups') || '{}');
  const isOpen = (gid, ...keys) => {
    if (keys.includes(active)) return 'open';
    return savedGroups[gid] ? 'open' : '';
  };

  wrap.innerHTML = `
  <style>
    .sb-group-toggle {
      display:flex; align-items:center; gap:10px; padding:10px 20px;
      font-size:12px; font-weight:600; color:var(--text-muted);
      text-transform:uppercase; letter-spacing:.06em;
      cursor:pointer; user-select:none; transition:color .2s;
    }
    .sb-group-toggle:hover { color:var(--text-primary); }
    .sb-group-toggle i.chevron {
      margin-left:auto; font-size:10px; transition:transform .25s ease;
    }
    .sb-group-toggle.open i.chevron { transform:rotate(180deg); }
    .sb-group-children {
      max-height:0; overflow:hidden; transition:max-height .3s ease;
    }
    .sb-group-children.open { max-height:400px; }
    .sb-group-children li a {
      padding-left:28px !important; padding-right:10px !important; font-size:13px !important;
    }
    /* La barra de desplazamiento del menú se veía como una línea dorada de arriba abajo:
       ahora casi no se ve y solo aparece con el mouse encima. */
    .sidebar { scrollbar-width:thin; scrollbar-color:transparent transparent; }
    .sidebar:hover { scrollbar-color:rgba(255,255,255,.16) transparent; }
  </style>
  <nav class="sidebar" id="sidebar">
    <div class="sidebar-logo">
      <div class="logo-mark"><img src="../assets/img/LogoOficial2.jpeg" alt="Fito Scents"></div>
      <span>Fitoscents</span>
    </div>
    <ul class="sidebar-nav">
      <!-- Ordenado por cómo se trabaja en el día, no por tipo de dato:
           arriba lo que se usa diario, abajo lo que se configura una vez. -->
      <li class="sb-label">Día a día</li>
      <li><a href="./dashboard.html" class="${active==='dashboard'?'active':''}"><i class="bi bi-house-door"></i> Hoy</a></li>
      <li><a href="./perfumes.html" class="${active==='perfumes'?'active':''}"><i class="bi bi-droplet"></i> Perfumes</a></li>
      <li><a href="./ventas.html"     class="${active==='ventas'?'active':''}"><i class="bi bi-receipt"></i> Ventas</a></li>
      <li><a href="./encargos.html"   class="${active==='encargos'?'active':''}"><i class="bi bi-kanban"></i> Encargos</a></li>
      <li><a href="./consignaciones.html" class="${active==='consignaciones'?'active':''}"><i class="bi bi-shop-window"></i> Puntos externos</a></li>

      <li class="sb-label">Negocio</li>
      <li><a href="./estadisticas.html" class="${active==='estadisticas'?'active':''}"><i class="bi bi-bar-chart-line"></i> Estadísticas</a></li>
      <li><a href="./costos.html"       class="${active==='costos'?'active':''}"><i class="bi bi-wallet2"></i> Costos</a></li>
      <li><a href="./clientes.html"     class="${active==='clientes'?'active':''}"><i class="bi bi-people"></i> Clientes</a></li>
      <li><a href="./pedidos.html"      class="${active==='pedidos'?'active':''}"><i class="bi bi-globe2"></i> Pedidos web</a></li>
      <li><a href="./suscriptores.html" class="${active==='suscriptores'?'active':''}"><i class="bi bi-envelope-heart"></i> Suscriptores</a></li>

      <li class="sb-label">Catálogo</li>
      <li><a href="./paquetes.html" class="${active==='paquetes'?'active':''}"><i class="bi bi-box2-heart"></i> Paquetes</a></li>
      <li><a href="./perfumes-completos.html" class="${active==='perfumes-completos'?'active':''}"><i class="bi bi-bag-heart"></i> Botellas completas</a></li>
      <li><a href="./accesorios.html" class="${active==='accesorios'?'active':''}"><i class="bi bi-bag-plus"></i> Accesorios</a></li>
      <li><a href="./catalogo-pdf.html" class="${active==='catalogo-pdf'?'active':''}"><i class="bi bi-journal-richtext"></i> Catálogo PDF</a></li>
      <li>
        <div class="sb-group-toggle ${isOpen('catalogo','marcas','categorias','notas')}" data-group="catalogo" onclick="toggleSbGroup(this)">
          <i class="bi bi-collection"></i> Marcas y notas
          <i class="bi bi-chevron-down chevron"></i>
        </div>
        <ul class="sb-group-children ${isOpen('catalogo','marcas','categorias','notas')}">
          <li><a href="./marcas.html"     class="${active==='marcas'?'active':''}"><i class="bi bi-bookmark"></i> Marcas</a></li>
          <li><a href="./categorias.html" class="${active==='categorias'?'active':''}"><i class="bi bi-tag"></i> Categorías</a></li>
          <li><a href="./notas.html"      class="${active==='notas'?'active':''}"><i class="bi bi-flower1"></i> Notas olfativas</a></li>
        </ul>
      </li>

      <li class="sidebar-divider"></li>
      <li>
        <div class="sb-group-toggle ${isOpen('ajustes_grp','ajustes','novedades','anuncios')}" data-group="ajustes_grp" onclick="toggleSbGroup(this)">
          <i class="bi bi-gear"></i> Ajustes
          <i class="bi bi-chevron-down chevron"></i>
        </div>
        <ul class="sb-group-children ${isOpen('ajustes_grp','ajustes','novedades','anuncios')}">
          <!-- Las tres de ajustes.html van en el orden de sus tarjetas; seguirSecciones() marca la que estás viendo -->
          <li><a href="./ajustes.html#disponibilidad"><i class="bi bi-toggles"></i> Tamaños y colores</a></li>
          <li><a href="./ajustes.html#descuento"><i class="bi bi-tags"></i> Descuento por cantidad</a></li>
          <li><a href="./ajustes.html#temporada"><i class="bi bi-calendar-heart"></i> Temporada</a></li>
          <li><a href="./ajustes.html#ia"><i class="bi bi-cpu"></i> Inteligencia artificial</a></li>
          <li><a href="./novedades.html" class="${active==='novedades'?'active':''}"><i class="bi bi-stars"></i> Aviso de novedades</a></li>
          <li><a href="./anuncios.html"  class="${active==='anuncios'?'active':''}"><i class="bi bi-megaphone"></i> Anuncios</a></li>
        </ul>
      </li>

      <li class="sidebar-divider"></li>
      <li>
        <label style="display:flex;align-items:center;gap:12px;padding:12px 20px;color:var(--text-muted);cursor:pointer;font-size:13.5px;transition:all 0.2s;">
          <i class="bi bi-wifi-off"></i>
          <span style="flex:1;">Modo Ahorro</span>
          <input type="checkbox" id="data-saver-toggle" onchange="window.toggleDataSaver(this)" style="width:18px;height:18px;accent-color:var(--accent);">
        </label>
      </li>
    </ul>
    <div class="sidebar-footer">
      <a href="../index.html" class="sidebar-link-index"><i class="bi bi-shop"></i> Ver tienda</a>
      <button class="btn-logout" id="btn-logout"><i class="bi bi-box-arrow-right"></i> Cerrar sesion</button>
    </div>
  </nav>
  <div class="sidebar-overlay" id="sidebar-overlay" onclick="closeSidebar()"></div>`;

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await signOut(auth);
    window.location.replace('../index.html');
  });

  restaurarScroll();
  seguirSecciones();

  // La barra de filtros ya está en el HTML cuando corre esto.
  initFiltrosAdmin();
}

/**
 * Páginas con varias secciones en el menú (Ajustes): marca la que estás viendo.
 *
 * Antes "Inteligencia artificial" se quedaba marcada siempre, aunque
 * estuvieras en Tamaños o en Temporada. Se toman los links del menú que
 * apuntan a una sección (#id) de esta misma página y se prende el de la
 * sección que está arriba en la pantalla. Al tocar uno se marca ese, aunque
 * su sección no alcance a subir hasta arriba (la última, si es corta).
 */
function seguirSecciones() {
  const pagina = location.pathname.split('/').pop() || 'index.html';
  const pares = [...document.querySelectorAll('#sidebar a[href*="#"]')]
    .filter(a => a.getAttribute('href').split('#')[0].replace('./', '') === pagina)
    .map(a => [a, document.getElementById(a.hash.slice(1))])
    .filter(([, sec]) => sec)
    .sort((x, y) => (x[1].compareDocumentPosition(y[1]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  if (!pares.length) return;

  const marcar = a => pares.forEach(([l]) => {
    l.classList.toggle('active', l === a);
    if (l === a) l.setAttribute('aria-current', 'location'); else l.removeAttribute('aria-current');
  });
  const porScroll = () => {
    let actual = pares[0][0];
    for (const [a, sec] of pares) if (sec.getBoundingClientRect().top <= 140) actual = a;
    const alFondo = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    if (alFondo && scrollY > 0) actual = pares[pares.length - 1][0];
    marcar(actual);
  };

  // Mientras baja sola hacia la sección que tocaste (scroll suave), no se recalcula:
  // se suelta al terminar de bajar (scrollend) o, si no se movió, a los 2 s.
  let fijo = false, soltar = 0;
  for (const [a] of pares) {
    a.addEventListener('click', () => {
      marcar(a);
      fijo = true;
      clearTimeout(soltar);
      soltar = setTimeout(() => { fijo = false; }, 2000);
      if (innerWidth <= 768) window.closeSidebar?.();
    });
  }
  window.addEventListener('scrollend', () => { fijo = false; clearTimeout(soltar); });
  // Son tres medidas por evento: no hace falta espaciarlas.
  window.addEventListener('scroll', () => { if (!fijo) porScroll(); }, { passive: true });

  const deEntrada = pares.find(([a]) => a.hash === location.hash);
  if (deEntrada) marcar(deEntrada[0]); else porScroll();
}

/** Dónde se quedó el scroll del menú, para esta pestaña. */
const SCROLL_KEY = 'sidebarScroll';

/**
 * Devuelve el menú a la altura en la que estaba.
 *
 * El panel son páginas separadas, así que el menú se construye de cero en
 * cada navegación y volvía siempre arriba: para llegar a las secciones del
 * final había que desplazarlo otra vez en cada salto.
 */
function restaurarScroll() {
  const sb = document.getElementById('sidebar');
  if (!sb) return;

  const guardado = +sessionStorage.getItem(SCROLL_KEY) || 0;
  if (guardado > 0) {
    // El navegador recorta solo si el contenido encoge.
    sb.scrollTop = guardado;
  } else {
    // Primera visita de la pestaña: al menos asegurar que la sección
    // en la que se está sea visible sin buscarla.
    const activo = sb.querySelector('a.active');
    if (activo && activo.offsetTop > sb.clientHeight - 60) {
      sb.scrollTop = activo.offsetTop - sb.clientHeight / 2;
    }
  }

  const guardar = () => sessionStorage.setItem(SCROLL_KEY, String(Math.round(sb.scrollTop)));

  // Acelerador por tiempo en vez de requestAnimationFrame: éste no corre en
  // pestañas de fondo y dejaba la última posición sin guardar si se pulsaba
  // un enlace justo después de desplazar.
  let ultimo = 0;
  sb.addEventListener('scroll', () => {
    const ahora = Date.now();
    if (ahora - ultimo < 120) return;
    ultimo = ahora;
    guardar();
  }, { passive: true });

  // Red de seguridad: al abandonar la página se guarda la posición exacta.
  window.addEventListener('pagehide', guardar);
}

window.toggleSbGroup = (el) => {
  el.classList.toggle('open');
  const children = el.nextElementSibling;
  if (children) children.classList.toggle('open');
  // Remember state
  const gid = el.dataset.group;
  const saved = JSON.parse(localStorage.getItem('sidebarGroups') || '{}');
  saved[gid] = el.classList.contains('open');
  localStorage.setItem('sidebarGroups', JSON.stringify(saved));
};

window.toggleSidebar = () => {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebar-overlay');
  if (sb) sb.classList.toggle('open');
  if (ov) ov.classList.toggle('open');
};

window.closeSidebar = () => {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebar-overlay');
  if (sb) sb.classList.remove('open');
  if (ov) ov.classList.remove('open');
};

// Initialize toggle state
document.addEventListener('DOMContentLoaded', () => {
  const chk = document.getElementById('data-saver-toggle');
  if (chk) chk.checked = localStorage.getItem('adminDataSaver') === '1';
});

window.toggleDataSaver = (chk) => {
  if (chk.checked) {
    localStorage.setItem('adminDataSaver', '1');
  } else {
    localStorage.removeItem('adminDataSaver');
  }
  // Reload page to apply new image settings immediately
  window.location.reload();
};

// ── Canasta (sobre ruedas): vive en canasta-panel.js ────────────────────────
iniciarCanasta();
