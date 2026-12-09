/**
 * deco-navidad.js — Los dibujos de la temporada de Navidad. Sin DOM: solo el
 * marcado, que catalog.js pone en los mismos lugares que la de Halloween
 * (.deco-temporada, .deco-pantalla, .modal-deco, .cart-empty-deco). Los
 * estilos y las animaciones viven en assets/css/temporada-navidad.css.
 *
 *   inicio:   luces de colores arriba y unos copos.
 *   pantalla: acebo en las esquinas, nieve que cae, esferas colgando y regalos
 *             (estos dos solo donde sobra orilla) y la esfera del scroll, que
 *             baja colgada de su listón conforme bajas la página.
 *   modal:    3 diseños (nieve, esferas, regalo); catalog.js elige uno por producto.
 *   carrito:  una esfera colgando y copos cuando no hay pedido.
 */

const r1 = n => Math.round(n * 10) / 10;

/** Copo de nieve de 6 brazos con ramitas, en un cuadro de 24×24. */
export function copo(clase = '') {
  const c = 12;
  const partes = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 2;
    const punta = [c + 10 * Math.cos(a), c + 10 * Math.sin(a)];
    const base = [c + 6 * Math.cos(a), c + 6 * Math.sin(a)];
    const rama = s => [base[0] + 3 * Math.cos(a + s * 0.8), base[1] + 3 * Math.sin(a + s * 0.8)];
    const [i1, i2] = [rama(1), rama(-1)];
    partes.push(`M${c} ${c}L${r1(punta[0])} ${r1(punta[1])}`);
    partes.push(`M${r1(i1[0])} ${r1(i1[1])}L${r1(base[0])} ${r1(base[1])}L${r1(i2[0])} ${r1(i2[1])}`);
  }
  return `<svg class="${clase}" viewBox="0 0 24 24" focusable="false"><path d="${partes.join('')}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** Esfera de árbol (con su gancho), en un cuadro de 24×32. `tono`: roja · verde · dorada. */
export function esfera(clase = '', tono = 'roja') {
  return `<svg class="${clase} esfera-${tono}" viewBox="0 0 24 32" focusable="false">
    <path class="es-gancho" d="M10 5.5 q2 -5 4 0" fill="none" stroke="currentColor" stroke-width="1.2"/>
    <rect class="es-tapa" x="8.5" y="5" width="7" height="4" rx="1.2"/>
    <circle class="es-cuerpo" cx="12" cy="20" r="11"/>
    <path class="es-franja" d="M1.6 18.5 q10.4 4 20.8 0 M1.4 22 q10.6 4 21.2 0" fill="none" stroke-width="1.1"/>
    <path class="es-brillo" d="M6 15.5 a7 7 0 0 1 5 -4.5" fill="none" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`;
}

/** Caja de regalo con moño, en un cuadro de 40×40. */
export function regalo(clase = '') {
  return `<svg class="${clase}" viewBox="0 0 40 40" focusable="false">
    <rect class="rg-caja" x="5" y="17" width="30" height="21" rx="2"/>
    <rect class="rg-tapa" x="3" y="11.5" width="34" height="7" rx="2"/>
    <rect class="rg-liston" x="18" y="11.5" width="4" height="26.5"/>
    <path class="rg-mono" d="M20 12 C 14 3 6 6 11 11.5 Z M20 12 C 26 3 34 6 29 11.5 Z"/>
  </svg>`;
}

/** Ramita de acebo: dos hojas y tres bolitas, en un cuadro de 64×48. */
export function acebo(clase = '') {
  const hoja = 'M0 0 C 4 -5 8 -3 11 -7 C 13 -3 17 -4 21 -8 C 22 -3 26 -2 30 -5 C 27 2 22 4 16 5 C 10 6 5 5 0 0 Z';
  return `<svg class="${clase}" viewBox="0 0 64 48" focusable="false">
    <path class="ac-hoja" transform="translate(30 26) rotate(-155)" d="${hoja}"/>
    <path class="ac-hoja" transform="translate(32 26) rotate(-25)" d="${hoja}"/>
    <circle class="ac-bola" cx="31" cy="27" r="4"/>
    <circle class="ac-bola" cx="25.5" cy="31" r="3.6"/>
    <circle class="ac-bola" cx="36" cy="31.5" r="3.4"/>
  </svg>`;
}

const copos = (clase, n) => Array.from({ length: n }, (_, i) => `<span class="${clase} n${i + 1}">${copo()}</span>`).join('');

export const DECO_NAVIDAD = {
  inicio: `<div class="dn-luces"></div>${copos('dn-copo', 3)}`,
  pantalla: `${acebo('dn-acebo dn-izq')}${acebo('dn-acebo dn-der')}
    <div class="dn-nieve">${copos('dn-cae', 12)}</div>
    <span class="dn-colgante c1">${esfera('', 'roja')}</span>
    <span class="dn-colgante c2">${esfera('', 'dorada')}</span>
    ${regalo('dn-regalo dn-reg-izq')}${regalo('dn-regalo dn-reg-der')}
    <!-- La esfera del scroll: baja colgada de su listón conforme bajas la página. -->
    <div class="dp-scroll"><span class="dp-hilo"></span><span class="dp-esfera">${esfera('', 'roja')}</span></div>`,
  modal: `${copos('md-copo', 3)}
    <span class="md-esfera e1">${esfera('', 'roja')}</span>
    <span class="md-esfera e2">${esfera('', 'verde')}</span>
    <span class="md-esfera e3">${esfera('', 'dorada')}</span>
    <span class="md-liston"></span>${regalo('md-mono')}`,
  carritoVacio: `<span class="ced-esfera">${esfera('', 'roja')}</span>${copos('ced-copo', 3)}`,
};
