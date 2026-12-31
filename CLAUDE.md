# FitoScents — Sistema de Decants

Tienda + panel admin de decants de perfume (Tijuana). **Vanilla JS con ES modules + Firebase
(Firestore/Auth). No hay backend ni build step**: los `.html` cargan los `.js` directo.

## Comandos

```bash
npm test          # Jest — 769 tests, con coverage
npm run lint      # ESLint sobre assets/js, admin, tests
node --check assets/js/ARCHIVO.js   # sintaxis rápida sin correr nada
```

Se prueba en **Live Server en :5501** (`.vscode/settings.json`), no en XAMPP. Live Server sirve el
**checkout principal** (`main`): lo editado en un worktree no se ve hasta hacer `git merge --ff-only` ahí. Los `.php` de `admin/`
(`get_git.php`, `proxy_upc.php`) sí requieren XAMPP, pero casi nunca se tocan.

## Mapa del código

```
index.html, producto.html,                      ← tienda pública (producto.html = página de
perfumes-completos.html, faq.html                  cada perfume, ?p=<marca-nombre>)
admin/*.html (18 páginas)                       ← una página por sección,
                                                  cada una importa admin/sidebar.js
assets/js/*.js                                  ← un módulo por página + módulos puros
assets/css/*.css                                ← variables.css + global.css + uno por página
firestore.rules                                 ← reglas de seguridad
tests/*.test.js                                 ← Jest, importan los módulos puros
cloudflare/vista-previa.js                      ← Worker (se pega a mano en Cloudflare, no se publica con el push):
                                                  vista previa con foto en ver.fitoscents.com/<slug> y, como ruta
                                                  fitoscents.com/producto.html* (nube naranja, SSL "Full"), en el link
                                                  de la tienda; a personas y a Google les pasa la página de siempre
assets/fonts/*.ttf                              ← Poppins y Playfair para el catálogo PDF (jsPDF necesita TTF)
assets/img/logo-fitoscents.png, -corto.png      ← logo de la barra sin fondo (extendido en PC, dos renglones en el celular)
assets/img/marcas/<slug>.png                    ← logos oficiales de las marcas, silueta blanca (el PDF la pinta dorada)
```

### Módulos puros (sin DOM, los que cubren los tests)

`lotes.js` (a qué botella va cada venta; `aplicarMovimientos` guarda lo que corrige "Revisar botellas"; `alAgregarBotella`: botella nueva → disponible) · `analisis-botellas.js` ("Revisar botellas" de Estadísticas a fondo: recorre las ventas de cada perfume en orden de fecha; corrige ventas en una botella comprada después, ventas que siguieron en una botella vieja, botellas que se pasan de sus ml o siguen después del Resto —lo que sobra va a la siguiente y propone su fecha real—, y avisa si falta registrar una botella; muestra la línea de tiempo por botella) · `clientes-util.js` · `stock.js` · `precios.js` · `catalogo-cache.js` ·
`imagenes.js` · `hero.js` · `cart.js` · `slug.js` ·
`search-engine.js` (búsqueda con acrónimos, sin espacios y con error de dedo solo si empieza con la misma letra; 1–2 letras solo al inicio de palabra; `puntajeBusqueda` ordena por coincidencia: nombre > marca > original del dupe, y la usan Perfumes y la tienda en "relevancia") ·
`alertas.js` (dashboard: resumen y recordatorios) · `pos-cliente.js` (atribución en la canasta) · `registro-dia.js` (canasta del día / editar día: tickets por cliente, `totalPorTicket`, botella sellada, mover al día) ·
`rentabilidad.js` (costo real por venta/botella, clientes atendidos, consumo para alertas) ·
`visitas.js` (contador propio: `visitas/AAAA-MM-DD {personas}`, sin contar al dueño) ·
`recordatorios.js` (links a Google Calendar con repetición) ·
`puntos-externos.js` (decants y probadores en barberías: botella asignada, ml que alcanzan, costo de probadores) ·
`temporada.js` (temporada especial vigente desde `config/tienda.temporada` `{id, activa, inicio, fin, titulo, texto}`; una a la vez, se elige en Ajustes → Temporada. `TEMPORADAS` trae cada una —`halloween`, `navidad`—: nombre, ícono, textos de la franja, sus 3 diseños de la ficha, el juego del paquete con sorpresa (Truco o Trato / ¿Quién elige?) y sus fechas de siempre (`fechasSugeridas`; Navidad cruza de año). Estilos en `assets/css/temporada-<id>.css`, todo bajo `html[data-temporada="<id>"]`; `?temporada=navidad` la simula solo en localhost) · `deco-navidad.js` (los dibujos de Navidad —luces, copos, acebo, esferas, regalos—; catalog.js los pone en `.deco-temporada`, `.deco-pantalla`, `.modal-deco` y `.cart-empty-deco`; los de Halloween vienen en el HTML) ·
`sorpresa.js` (paquetes sorpresa como la Calaverita: disponibilidad, una a `precioExtra` por paquete de su temporada, "elige 1" al venderla en el panel) ·
`notas-olfativas.js` (qué significa cada nota de la pirámide: el globito al pasar el cursor o tocarla; busca alias, la nota contenida más larga y la familia) ·
`inspirado.js` ("Inspirado en": el original del dupe en `perfume.inspiradoEn`; si está en la tienda enlaza a su página, si no muestra nombre e imagen guardados) ·
`estado-stock.js` (agotado / por acabarse según lo que queda en la botella en uso y las compradas después; al registrar ventas solo sube, al medir en Estadísticas manda lo medido; `estadoDesfasado` lo usa "Revisar botellas", y las bajadas —agotado → disponible— van sin marcar) ·
`merma.js` (lo que se va sin registrarse —probadas, uso propio, lo que queda en el embudo—; se aprende de las botellas terminadas con lo registrado, por perfume o tu promedio; solo adelanta "por acabarse" y muestra "≈X con N% de merma", nunca marca agotado) ·
`filtros-perfumes.js` (filtros, atajos de "Revisar" con conteo y orden del catálogo del panel; se guardan en la sesión y sobreviven al guardar un perfume) ·
`compra-rapida.js` (la tarjeta ya no lista precios: "Desde $X ▾" o la bolsita despliegan los tamaños y **tocar uno lo agrega** —el PRO, al tocar el color—; antes había que elegir y luego tocar la bolsita y en el celular se iban sin agregarlo; el renglón del carrito lleva la misma `key` que la ficha) ·
`descuento-cantidad.js` (descuento por llevar varios decants: 3 → 5 %, 5 → 7 %, 10 → 10 %, en `config/tienda.descuentoCantidad {activo, niveles}` desde Ajustes → Descuento por cantidad; sin nada guardado va encendido con esos niveles. Solo cuentan decants sueltos y PRO —paquetes, sorpresa, combos y accesorios no—. La bolsa muestra el empujón "agrega 1 más", subtotal y descuento; el mensaje de WhatsApp lleva los tres) ·
`costo-paquetes.js` (cuánto cuesta y cuánto deja un paquete por tamaño, con el promedio de las botellas de cada perfume sin las raras; si un perfume sale muy barato para su precio —10 ml a más de 6× el líquido— se usa el costo típico de la tienda y se avisa; precio sugerido ~18 % bajo sueltos sin bajar de 40 % de ganancia. Lo muestra Paquetes en la lista y al armar uno) ·
`compartir-perfume.js` (lo que mandas cuando preguntan por un perfume: el texto de "copiar precios" del panel, sin asteriscos, y los datos de la imagen; `VISTA_PREVIA` es la dirección del Worker) ·
`catalogo-paginas.js` (catálogo PDF: qué perfumes entran —sin agotados—, Mujer/Hombre/Unisex por marca A→Z, hojas de 6, índice con número de hoja, datos curiosos, novedades desde una fecha; `LOGOS_MARCAS` debe coincidir con `assets/img/marcas`, lo vigila un test) ·
`catalogo-pdf.js` (DOM: dibuja el catálogo con jsPDF; modo digital con links y modo imprenta con 3 mm de sangrado) · `catalogo-admin.js` (página admin/catalogo-pdf.html) ·
`lienzo-perfume.js` (DOM: dibuja la imagen 1080×1350 en canvas y la ventana Compartir/Copiar/Guardar; botón 🖼 en Perfumes y en el POS) ·
`similares.js` (productos similares de la página de producto) · `pro.js` (decant PRO: 5/10 ml a +`reforzadaVenta`, 7 colores) ·
`newsletter.js` (validar correo, documento `suscriptores/<correo>`, armar el correo de novedades para Brevo) ·
`estadisticas-ventas.js` (qué se mueve: piezas por perfume, género, talla y día; incluye perfumes completos de ventas y encargos entregados; filtro por tamaño, `conUnisex` mete los unisex en Hombre y Mujer —marcados—, `porTalla` en el ranking y `observaciones` en frases) ·
`esqueleto.js` (esqueletos de carga del panel: un contenedor pide el suyo con `data-esq="tabla:10:8:foto"`, `tarjetas:6:150` o `lista:5:44` y `arranque-panel.js` lo pinta; las ruedas son solo para botones) · `arranque-panel.js` (DOM: lo primero que corre en cada página del panel, sin esperar a Firebase: esqueletos, cifras "$0"/"0 perfumes" → barra, filtros del celular, vista de Perfumes y la búsqueda guardada de `<input data-recordar="clave:campo">`; lo que escribas mientras carga manda sobre lo guardado) · `prueba-estres.js` (`?estres=1` en Live Server agrega productos exagerados en memoria para probar la tienda) ·
`ia-perfume.js` (prompt de la IA de decants) · `ia-completos.js` (prompt de la IA de perfumes completos: presentaciones que existen, precio de mercado en México y sugerido; descarta precios fuera de rango) ·
`completo-decant.js` (botella completa ↔ decant: al dar de alta una completa se elige el decant y se llena la ficha sin IA —notas, duración y estela salen de la descripción con `ficha.js`—; se liga por `perfumes_completos.decantId`, las viejas por nombre y marca; en la página del decant, "También lo tenemos completo" o "¿Lo buscas en botella completa?" por WhatsApp. **Marcadas con un toque**: viven en el decant, `perfumes/{id}.completo {activo, tamanos:[100], precios:{px100}, disponibilidad: 'preguntar'|'en-stock'|'bajo-pedido'}`, sin ficha aparte y con precio opcional; `juntarCompletos` las une con las fichas y, si hay ficha ligada, esa manda) ·
`completos-rapido.js` (DOM: Botellas completas → "Todos mis perfumes", un interruptor por decant, tamaño y precio en una ventanita que flota sobre la lista —no mueve las demás filas; se cierra al tocar fuera o con Esc—, prender/apagar todos con Deshacer) ·
`canasta.js` (reglas de la canasta del panel, sin DOM: agregar, cambiar tamaño/PRO/perfume/precio, juntar o quitar clientes, descuento por cantidad, cambio y billetes; cada operación regresa una canasta nueva, así funciona Deshacer. El precio de trato (lapicito del renglón, `editarPrecio`) va en `precio` y el normal en `precioLista`, y ningún descuento lo mueve; lo rebajado por cantidad lleva `porCantidad` y `ajustarDescuento` lo recalcula solo si cambian las piezas. Resto: uno por botella; Resto y Completo no cuentan para el descuento) · `canasta-panel.js` (DOM: la canasta en todas las páginas del panel, la monta `admin/sidebar.js`; los toques pasan por `alTocar`, que primero guarda el precio a medio escribir; `window.canasta` y `addToPosCart` son la entrada para las demás) · `hoja.js` (DOM: `abrirHoja` y `preguntar`, las ventanas del panel: hoja desde abajo en el celular, centrada en PC; usarlas en lugar de un Swal nuevo) · `teclado.js` (DOM: en el celular suelta la búsqueda al cerrar el teclado, deslizar o tocar otra cosa; si se queda con el foco, el siguiente toque vuelve a abrir el teclado y regresa la página arriba) ·
`entregas.js` (zonas de entrega por distancia con su costo y formas de pago de las completas, en `config/tienda.entregaCompletos`; cada botella trae todo marcado y guarda lo desmarcado en `sinZonas`/`sinPagos`, así una zona nueva les llega a todas) ·
`disponibilidad.js` (apagadores de envases para toda la tienda, en Ajustes → Disponibilidad: tamaños 2/3/5/10/30 ml en `config/tienda.tallasApagadas` —el 2 ml además en `disable2ml`, también en `costosOperativos`, o la sincronización del panel lo regresa— y colores PRO por tamaño en `proApagados.{5,10}`; un tamaño apagado sale "Agotado" en la ficha y no se ofrece en la tarjeta; un tamaño PRO sin colores no se ofrece) · `importar-precios.js` (Perfumes → "Importar precios": lee la tabla del Excel o del CSV de "Exportar Lista" —columna Perfume/Nombre y tamaños "5 ml 2027" o "5ml", nunca hoy/ganancia/vs—, encuentra cada perfume por nombre y marca y arma los cambios; una celda vacía no toca nada; guarda por campo `precios.X` con `tamanos` al día; `csvDePrecios` es el respaldo que se descarga antes de guardar) · `lector-xlsx.js` (lee un .xlsx sin librerías: zip + XML, toma el último resultado guardado de cada fórmula) · `importar-precios-panel.js` (DOM: la vista previa por tamaño y perfume, confirmar, respaldo y Deshacer)

**Página de producto:** `producto.html` carga el mismo `catalog.js` con `<body data-pagina="producto">`
(`ES_PRODUCTO`); la ficha es el marcado del antiguo modal (`#modal`) mostrado como página. Las tarjetas
son `<a href="producto.html?p=...">` y los links viejos `#/perfumes/slug` redirigen. El encabezado,
el carrito, el pie y la decoración de temporada están **duplicados en index.html y producto.html**
(en PC, `colocarFichaEnPagina` baja la pirámide y los perfumes de un paquete a franjas a todo lo ancho):
un cambio ahí va en los dos. Los estilos de la tienda viven en `assets/css/tienda.css` (antes inline). `assets/css/marca.css` va en las **4 páginas públicas**: el logo (link al inicio, con destello), el alto de la barra (`--alto-barra`, lo usan los filtros pegados y las temporadas: no escribir 62px) y que el texto no se seleccione (`user-select`; solo los campos).
En el encabezado, **"Admin" solo se ve en el navegador del dueño** (`fs_dueno`) o con sesión; los clientes ven la lupa (`buscarRapido`), que abre el **buscador rápido** encima de la página (resultados al instante con foto, marca y "Desde $X"; vacío = "Lo más buscado"; `search-engine.js → buscarProductos`, `populares`). En el celular (≤599 px) el inicio va compacto: botones lado a lado, ventajas en tira deslizable y el escaparate como tarjeta horizontal. Saltar a `#catalogo` aparta el alto de lo pegado arriba (`ajustarAnclaCatalogo`). El menú "Desde $X" se acomoda (no se cierra) con el teclado y el scroll. Al buscar, ordenar o filtrar, `verDesdeElPrimero` regresa al primer resultado. La pestaña "Completos" del catálogo es un link a `perfumes-completos.html`.

`config/costosOperativos` es **privado**; la tienda solo lee `config/tienda` (`disable2ml`, `reforzadaVenta`, `temporada`, `entregaCompletos`, `tallasApagadas`, `proApagados`, `descuentoCantidad`).
**Tallas de decant: 2, 3, 5, 10 y 30 ml.** La tienda y el POS las toman de `precios`; donde estaban fijas (formulario de Perfumes, `ventas.js`, estadísticas, `rentabilidad.js`, consignaciones) ya incluyen el 30.
`perfumes-completos.html?p=<id>` abre esa botella (es el link de "También lo tenemos completo").

**Patrón del proyecto: la lógica testeable se extrae a un módulo puro que el test
importa de verdad.** Nunca copies la lógica dentro del spec — si necesitas probar algo
que vive dentro de un archivo de página, primero extráelo.

### Archivos grandes — no los leas completos

`ventas.js` (2400 líneas) · `perfumes.js` (1775) · `catalog.js` (1447) · `estadisticas.js` (1060)

Búscalos con `grep -n 'nombreDeFuncion' archivo` y lee solo el rango con
`sed -n '400,480p'`. Leer uno completo se come decenas de miles de tokens.

### Colecciones de Firestore

`perfumes` · `ventas` · `paquetes` · `categorias` · `accesorios` · `marcas` · `novedades` ·
`pedidos` · `consignaciones` · `insumos` · `config` · `perfumes_completos` · `ordenes_completos` ·
`visitas` · `suscriptores` (newsletter: el visitante solo puede crear)

`perfumes`, `marcas`, `categorias`, `paquetes`, `accesorios`, `novedades` y `config` son de
**lectura pública** — se pueden consultar sin auth para verificar datos reales.

## Convenciones que rompen cosas si se olvidan

- **Cache-busting**: al editar un `.js` hay que subir el `?v=` en el/los HTML que lo cargan,
  o el navegador sirve el viejo. Verifica qué versión se está cargando de verdad antes de
  concluir que un cambio "no funcionó".
  ```bash
  grep -rn 'perfumes\.js?v=' admin/*.html   # ver dónde está
  ```
- **Escrituras a Firestore por campo**: usar dot-notation (`{'precios.5': 90}`), no
  sobreescribir el objeto completo.
- **Nunca mostrar precio por mililitro** al cliente. Para empujar la talla grande se usa
  el **ahorro absoluto** (`precios.js → ahorroPorTalla`).
- **Clientes temporales**: los `Cliente 12` de Sobre Ruedas son gente de paso: no salen en el directorio (`claveDirectorio`). Nunca
  agruparlos por nombre ni contarlos como recurrentes (`clientes-util.js`).
- **Un campo de precio vacío significa "esa talla no se vende"**, no "falta llenarlo".
  Nada automático debe rellenarlo al editar un perfume existente.
- `firestore.rules` **no se aplica al guardarlo**. Requiere `firebase deploy --only firestore:rules`.
- **Producción es GitHub Pages** en `fitoscents.com` (dominio de Cloudflare; archivo `CNAME`; el viejo `rodolfohubster.github.io/decants` redirige). Se publica en cada push a
  `main`). `firebase.json` no aplica al sitio en vivo. GitHub guarda ~10 min en caché, así que
  un `import` de un módulo al que le agregaste exports va con versión: `from './cart.js?v=2'`. También dentro de los módulos puros: Jest ignora el `?v=` (`moduleNameMapper` en `jest.config.js`).
- **Página nueva del panel**: en su `<head>`, después de `global.css?v=2`, va `<script type="module" src="../assets/js/arranque-panel.js"></script>`. Sin él, `.page-body` queda oculto hasta que `sidebar.js` lo importa (o 2.5 s). Lo que el HTML trae en "0" mientras carga, que sea una cifra que la página siempre llena.
- **No hacer commits por el dueño**: editar, copiar al checkout principal y darle los comandos.
- **Capas del panel**: canasta 900/910 → modales de página 1000+ → `hoja.js` 9200 → SweetAlert2 9300 → avisos 9999. La canasta estaba en 9010 y tapaba la ventana del cliente: nada fijo del panel va arriba de 1000 salvo esas.
- **Canasta en el navegador**: `fitoCart` (renglones), `posClientNames`, `posClientInfo` (`{cid: {metodo, estado}}`, cómo paga y si queda a deber; lo lee `ventas.js` al registrar), `fitoCatalogo` (precios para cambiar de tamaño o de perfume sin ir a Firestore; lo escriben Perfumes y Ventas) y `fitoListaNegra`.
- **Avisos del panel** (`toast-container`): el contenedor va **fuera de `.app-shell`** y con la clase `toast-container` (la que lo deja fijo). Dentro, el flex lo volvía una columna más y cada aviso apretaba la página. Lo mismo para cualquier cosa suelta: en `.app-shell` solo van `#sidebar-wrap` y `.main-content`.
- **Secciones en el menú** (Ajustes): un link `pagina.html#id` del menú se marca solo según la tarjeta que estás viendo (`sidebar.js → seguirSecciones`); la tarjeta necesita ese `id` y el orden del menú debe ser el de la página.
- **Imágenes siempre por `cloudinary.js`** (`imgCard`, `imgCart`, `imgThumb`): nunca `src="${p.imagen}"`
  directo — descarga el original y se salta el modo ahorro.
- **"Volver" usa `history.back()`**: el navegador puede revivir la página (bfcache) sin correr `load()`, con su memoria vieja. Lo que dependa de otra página se relee en `pageshow` (`e.persisted`); el carrito ya lo hace con `refrescarPedido`.
- **Botella sellada** (talla `'Completo'`, `registro-dia.js → esSellada`): no sale de la botella abierta, así que no lleva lote, y siempre lleva `costoCompleto` (sin él, la ganancia usaba el costo de la botella abierta). Lo piden Editar venta y Registrar ventas.
- **Ningún tamaño viene marcado al abrir un perfume** (`cart.js → tallaPreelegida`): solo si hay una opción o ya lleva uno en el pedido. Con el primero marcado, la gente compraba 2 ml sin querer.
- **Toque en el celular**: `catalog.css` quita el resaltado azul del navegador en toda la tienda (`html { -webkit-tap-highlight-color: transparent }`); cada botón responde con su propio `:active` dorado. Los `:hover` que mueven o agrandan van dentro de `@media (hover: hover)`: en el celular se quedaban pegados después de tocar.
- **Esqueletos de la tienda**: se arman con las clases de la tarjeta real (`.card-img`, `.card-body`, `.cpill`) y texto transparente, para que midan igual que lo que llega.
- **Variables CSS**: usar los tokens de `variables.css`. `--surface`, `--text`, `--gold` son alias.
- **Familias olfativas en masculino** (Cítrico, Amaderado, Marino): los perfumes guardan el nombre
  exacto; una variante crea un duplicado.

## Gotchas del entorno

- El **panel del navegador no compone frames**: una transición CSS se lee congelada en su
  valor inicial. Para medir, forzar `style.transition = 'none'` antes.
- En **Windows los globs devuelven `admin\archivo.html` con backslash** — un chequeo
  `.startswith('admin/')` falla silenciosamente.
- El panel del navegador reporta **`prefers-reduced-motion: reduce`**: las animaciones que lo respetan
  no corren ahí. Para probarlas, sobreescribir `window.matchMedia` en la consola.
- **Firestore no garantiza el orden de las claves en objetos anidados** (`lotes`, `precios`): comparar
  con `JSON.stringify` da "distinto" entre dos lecturas idénticas. Para verificar, ordenar claves en
  todos los niveles. Y guardar el estado previo en `window`, no en `const` (no sobrevive entre llamadas).
- **Heredocs largos fallan en esta shell** (~130+ líneas): escribir el script a un archivo y ejecutarlo.
- La **tienda guarda el catálogo 5 min por pestaña** (`catalogo-cache.js`): un cambio del panel no se ve en una pestaña ya abierta. En el navegador del dueño (`fs_dueno`, lo pone `admin/sidebar.js`) siempre se trae fresco.
- Los **errores viejos de consola persisten** en el panel citando `?v=` que ya no se cargan.
  Confirma la versión real antes de creerles.

---

# Uso de modelos y de contexto

El modelo de la sesión principal lo elige Rodolfo en el selector de la app; esto no lo
cambia un archivo. Lo que sí se controla desde aquí es **a qué subagente se delega**, y
cada subagente tiene su modelo fijado en `.claude/agents/`.

## Cuándo delegar

| Tarea | Subagente | Modelo |
|---|---|---|
| "¿Dónde está X?", "¿qué archivo maneja Y?", barrido por varios archivos | `buscador` | Haiku |
| Correr tests / lint / sintaxis y reportar solo lo que falla | `verificador` | Haiku |
| Revisar un cambio ya hecho buscando bugs | `revisor` | Sonnet |
| Diseñar un cambio que toca varios archivos grandes | `arquitecto` | Opus |
| Escribir o editar el código | — | sesión principal |

## Cuándo NO delegar

Delegar tiene costo fijo: el subagente arranca en frío y vuelve a derivar el contexto.

- **Si ya sabes el archivo y la línea, edita directo.** No mandes un subagente a confirmar
  lo que ya está en contexto.
- **Si la respuesta cabe en un `grep`**, corre el `grep`. Un subagente para eso cuesta más.
- **Nunca delegues una edición de una sola línea.**

La ganancia real de Haiku está en lo que **no** entra al contexto principal: barridos que
leerían diez archivos, o salidas de Jest de cientos de líneas cuando solo importa si pasó.

## Disciplina de contexto

1. **`grep -n` antes de `cat`.** Leer un archivo completo es último recurso.
2. **Leer por rangos** (`sed -n '120,190p'`), no de 1 a 2000.
3. **Recortar la salida**: `| tail -20`, `| head -30`, `--short`, `--oneline`.
4. **Llamadas independientes en paralelo**, en un solo mensaje.
5. **No releer un archivo recién editado para "verificar"** — si el edit falló, avisa solo.
6. **No repetir de vuelta código que ya se mostró.** Describir el cambio basta.
