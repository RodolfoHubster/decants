/**
 * tour.js — La guía de bienvenida de la tienda (driver.js). Sale sola la
 * primera vez y con el botón "Ver guía" del pie. Va de arriba hacia abajo y,
 * al terminar o cerrarla, regresa al inicio: el último paso está en el pie y
 * dejaba a la gente hasta abajo.
 */
export function initTour() {
  const driver = window.driver?.js?.driver;
  if (!driver) return;

  const tourObj = driver({
    showProgress: true,
    animate: true,
    smoothScroll: true,
    allowClose: true,
    popoverClass: 'driverjs-theme',
    nextBtnText: 'Siguiente →',
    prevBtnText: '←',
    doneBtnText: '¡Listo!',
    progressText: '{{current}} de {{total}}',
    stagePadding: 6,
    stageRadius: 10,
    popoverOffset: 14,
    steps: [
      {
        popover: {
          title: '¡Bienvenido a Fitoscents!',
          description: 'Decants de perfumes 100% originales ✨ Te muestro en un minuto cómo encontrar tu aroma y hacer tu pedido.',
          align: 'center',
          showButtons: ['next', 'close']
        }
      },
      {
        element: '.btn-buscar',
        popover: {
          title: 'Busca tu perfume',
          description: 'Toca la lupa desde cualquier parte de la página y escribe el nombre o la marca. Te salen al instante con foto y precio: tocas uno y vas directo a él.',
          side: 'bottom',
          align: 'end'
        }
      },
      {
        element: '.filter-bar',
        popover: {
          title: 'Explora el catálogo',
          description: 'Aquí también puedes buscar, o usar Filtros y las categorías para ver solo lo de dama, caballero o unisex.',
          side: 'bottom',
          align: 'center'
        }
      },
      {
        element: '#grid .pcard:not(.skel-pcard)',
        popover: {
          title: 'Elige tu tamaño',
          description: 'Toca un perfume para ver sus notas y tamaños. Con «Desde $…» ves los precios ahí mismo, y con la bolsita de la foto lo agregas a tu pedido.',
          side: 'bottom',
          align: 'center'
        },
        // En el celular la tarjeta es alta: centrada, la ventanita le tapaba
        // los precios. Se sube justo debajo de la barra de filtros (que se
        // queda pegada arriba) para que quepa abajo.
        onHighlightStarted: (el) => {
          const barra = document.querySelector('.filter-bar');
          if (!el || !barra) return;
          const pegada = parseFloat(getComputedStyle(barra).top) || 0;
          el.style.scrollMarginTop = `${pegada + barra.offsetHeight + 8}px`;
          // 'instant': la página tiene scroll-behavior:smooth y, a medio
          // camino, driver.js la volvía a centrar.
          el.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      },
      {
        element: '.btn-cart-header',
        popover: {
          title: 'Tu pedido',
          description: 'Aquí se junta lo que vas agregando. Cuando termines, envíalo por WhatsApp y te confirmamos.',
          side: 'bottom',
          align: 'end'
        }
      },
      {
        element: '#wa-fab',
        popover: {
          title: '¿Dudas? Escríbenos',
          description: 'Toca aquí para mandarnos un WhatsApp directo con tus preguntas o tu pedido.',
          side: 'left',
          align: 'end'
        }
      },
      {
        element: '.btn-completos',
        popover: {
          title: 'Perfumes completos',
          description: 'Botellas originales selladas. Toca aquí para ver ese catálogo.',
          side: 'bottom',
          align: 'center'
        }
      },
      {
        element: '.btn-faq',
        popover: {
          title: 'Preguntas frecuentes',
          description: 'Originalidad, envíos, pagos y más: aquí resolvemos tus dudas.',
          side: 'bottom',
          align: 'center'
        }
      },
      {
        element: '.footer-social',
        popover: {
          title: 'Síguenos',
          description: 'Encuéntranos en Instagram, TikTok y Facebook para ver novedades y promociones.',
          side: 'top',
          align: 'center'
        }
      }
    ],
    onDestroyStarted: () => {
      if (!tourObj.hasNextStep() || confirm('¿Salir de la guía?')) {
        tourObj.destroy();
      }
    },
    onCloseClick: () => {
      tourObj.destroy();
    },
    // Al terminar (o cerrarla) de vuelta al inicio. Un instante después:
    // driver.js, al cerrar, regresa el foco a donde estaba y eso movía la página.
    onDestroyed: () => {
      const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => window.scrollTo({ top: 0, behavior: suave ? 'smooth' : 'instant' }), 60);
    }
  });

  // La primera vez, sola.
  let yaLaVio = false;
  try { yaLaVio = !!localStorage.getItem('fitoscents_tour_seen'); } catch { /* sin almacenamiento */ }
  if (!yaLaVio) {
    setTimeout(() => {
      tourObj.drive();
      try { localStorage.setItem('fitoscents_tour_seen', 'true'); } catch { /* sin almacenamiento */ }
    }, 1500);
  }

  // Botón "Ver guía" del pie.
  const btnManual = document.getElementById('btn-start-tour');
  if (btnManual) {
    btnManual.addEventListener('click', () => {
      tourObj.drive();
    });
  }
}
