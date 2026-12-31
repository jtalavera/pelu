# HU-151 · «Comprobantes de la caja» legible en el celular

**Como** administradora **quiero** ver el diálogo «Comprobantes de la caja» en el celular con cada cifra con su nombre y sin
tener que recorrer pantallas enteras, **para** revisar los cobros de la caja desde el teléfono.

Mockup aprobado: «Comprobantes de la caja en el celular» (capturas reales a 390 px, claro y oscuro).

## Qué pasa hoy (menos de 768 px)

- Cada comprobante apila siete datos y tres cifras sin nombre («110.000», «—», «110.000»): no se sabe cuál es lo facturado, la
  propina o lo cobrado. El «Total» son tres números sueltos.
- Las cuatro tarjetas de resumen van una debajo de otra y ocupan casi una pantalla; la lista queda lejos.
- Cada fila mide unos 200 px: se ven dos a la vez.

## Criterios de aceptación (menos de 768 px)

1. **Cifras con nombre.** Cada comprobante muestra «Cobrado» (arriba a la derecha, bajo el cliente) y «Facturado», y la propina
   como hasta ahora («… con la factura», «+… después») o el texto «Sin propina» cuando no hay.
2. **Fila compacta.** Primera línea: cliente (puede ocupar dos líneas, no se corta) y cobrado; segunda: número · fecha · medio
   de pago; tercera: facturado y propina. Una fila de una sola línea de cliente mide menos de 125 px.
3. **Resumen 2×2.** Las cuatro tarjetas van de a dos por fila y sin su texto de ayuda; el primer comprobante se ve al abrir el
   diálogo sin desplazarse.
4. **Total con nombres.** «Facturado», «Propinas» y «Cobrado» sobre sus cifras.
5. **Sin desborde.** Nada se desplaza hacia el lado: el diálogo cabe en el ancho de la pantalla.
6. **Escritorio igual.** Desde 768 px (la tabla con su encabezado) y desde 640 px (tarjetas con su texto de ayuda) no cambia nada:
   no se ven los nombres de cifra de las filas ni del total, y las tarjetas conservan su ayuda.
7. **Datos intactos.** Cifras, totales, filtros, búsqueda y el tamaño fijo del diálogo (HU-150) siguen igual.

## Fuera de alcance

- Los filtros siguen en dos filas, como hoy.

## Verificación

- Playwright `hu-151-caja-detalle-celular.spec.ts` (criterios 1 a 6) y los specs `hu-115` y `hu-150` sin cambios.
