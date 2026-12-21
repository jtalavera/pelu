# HU-120 · Comprobante: el estado en un solo lugar y los paneles como hoja

**Como** administradora,
**quiero** ver el estado de un comprobante dicho una sola vez y que lo que abro con «Compartir» o «⋯» aparezca a la vista,
**para** no leer «En proceso» y «Se está enviando a SIFEN» en dos lugares, ni tener que bajar a buscar el panel que abrí.

## Qué pasaba

- El estado se decía dos veces: una píldora «En proceso» arriba a la derecha y, más abajo, un recuadro azul «Se está enviando a
  SIFEN. Esta pantalla se actualiza sola.».
- «Compartir» y las opciones del «⋯» (Anular, Revalidar, Cancelar ante SIFEN, Identificar al cliente, Detalle técnico) abrían su
  panel debajo de la fila de botones, al final de un cuadro con scroll: en el celular quedaba fuera de la pantalla.

## Criterios de aceptación

1. Mientras SIFEN trabaja, el detalle muestra **una sola tarjeta de estado** (ámbar, con ruedita): «En proceso» y debajo
   «Enviando a SIFEN · esta pantalla se actualiza sola». No hay píldora aparte ni recuadro azul.
2. Cuando SIFEN aprueba, la misma tarjeta pasa a verde: «Aprobada» y «SIFEN validó el comprobante».
3. Un comprobante que nunca fue a SIFEN, el anulado y el que requiere atención mantienen la píldora de siempre (sin tarjeta).
4. «Compartir» y cada opción del «⋯» abren su panel como **hoja sobre el comprobante** (como «Agregar propina»): sube desde el
   borde inferior del mismo cuadro, con el fondo atenuado detrás, entra siempre en la pantalla y su contenido se desplaza dentro de
   la hoja (máximo 85 % del alto).
5. La hoja se cierra con la ✕, tocando el fondo atenuado o con Escape; Escape cierra solo la hoja, el comprobante sigue abierto.
6. Textos en español e inglés, tema claro y oscuro; la ruedita no gira si la persona pidió menos movimiento.

## Verificación

- Vitest `InvoiceStatusCard.test.tsx` y `InvoicePanelSheet.test.tsx`.
- Playwright `hu-120-comprobante-estado-y-hoja.spec.ts` (criterios 1 a 5). Los specs que abren paneles del comprobante usan los
  mismos `data-testid` (`invoice-panel-*`, `invoice-panel-close-*`); `openInvoicePanel` cierra primero una hoja que siga abierta.
