# HU-93 — «Compartir»: la lista de lugares como tabla alineada

**Como** administradora del salón, **quiero** que la lista de «Compartir» se lea como una tabla, con cada dato
en su columna **para** encontrar y copiar el enlace de cada lugar sin que los textos salten de una fila a otra.

Mockups: opción A de https://claude.ai/artifact/AcU1Bbbpx7JQbsC4PKYuJN. Disparador: en la lista de
[HU-90](HU-90-compartir-lista-por-lugar.md) la dirección se partía en 3–4 líneas y las reservas y los botones caían
en un lugar distinto en cada fila, porque cada fila era su propia grilla y los botones se pegaban a la derecha con
anchos distintos. **Cambia solo la presentación de HU-90**: los enlaces, los textos, el QR, el cartel y las
reservas por lugar son los mismos.

## Contexto

Es solo frontend (sin cambios en backend ni API). Las acciones secundarias de cada lugar —«Texto para la bio»,
«Mensaje de WhatsApp», «Descargar QR» y «Cartel»— pasan al menú «⋯» de su fila (`MoreActionsMenu`, como pide
CLAUDE.md para las acciones secundarias de una fila). Los textos que se abren (bio, mensaje de WhatsApp) siguen
apareciendo bajo su fila, con «Copiar texto» y «Cerrar».

## Criterios de aceptación

1. **Una grilla con títulos.** En escritorio ancho (desde 1600 px de pantalla) la lista tiene los títulos «Lugar · Reservas» (el enlace va
   debajo del nombre del lugar, así entra completo) y el lugar, el enlace, las reservas, «Copiar enlace» y «⋯» caen
   en la misma vertical en todas las filas.
2. **El enlace en una línea.** El enlace de cada lugar se lee en una sola línea (si no entra, se corta con «…» y
   muestra el enlace completo al pasar el mouse) y «Copiar enlace» mide lo mismo en todas las filas, igual que las
   filas entre sí.
3. **«—» sin reservas.** Los lugares sin reservas muestran «—» (para un lector de pantalla sigue diciendo «Sin
   reservas todavía») y una nota lo explica; los que tienen muestran el número y una barra, alineados a la derecha
   en la misma columna.
4. **Menú «⋯».** Solo Instagram («Texto para la bio»), WhatsApp («Mensaje de WhatsApp») y el cartel («Descargar
   QR», «Cartel») tienen «⋯»; Google, Facebook y TikTok no. El menú se abre, elegir una opción lo cierra, Esc lo
   cierra y la opción cuyo texto está abierto queda marcada.
5. **Celular.** Cada lugar muestra nombre y reservas arriba, el enlace debajo, y «Copiar enlace» a todo el ancho
   con «⋯» al lado; los títulos de columna no se muestran; sin scroll horizontal y con botones de al menos 44 px.
6. **Tema oscuro.** Los títulos, los enlaces, los números y el menú se leen en tema oscuro.
7. **Pantalla mediana.** Entre el celular y el escritorio ancho (por ejemplo 1280 px, donde el menú de la app y el
   de Configuración le quitan lugar a la lista) cada lugar va apilado como en el celular, con el enlace completo en
   una línea (más de 300 px) y sin scroll horizontal; la grilla de columnas no se usa si el enlace no entra.

## Fuera de alcance

- Cambiar qué hay en cada fila, el orden de los lugares o cómo se cuentan las reservas (HU-90 / RSV-10).
- Agregar un ícono a «Copiar enlace»: el mockup lo mostraba, pero el botón queda con texto como el resto de la pantalla.

## Pruebas

`e2e/tests/hu-93-compartir-tabla-alineada.spec.ts` (un test por criterio) y
`src/frontend/src/components/BookingShareSection.test.tsx` (unitarias). `hu-90-compartir-lista-por-lugar.spec.ts` y
`rsv-a6c-compartir-qr-y-origen.spec.ts` se actualizaron: las acciones secundarias ahora se eligen desde el menú
«⋯» (helper `chooseShareAction`).
