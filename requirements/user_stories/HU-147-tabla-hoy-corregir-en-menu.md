# HU-147 · «Comprobantes de hoy»: «Corregir y reenviar» en el menú ⋮

> Mockup aprobado: «Comprobantes de hoy: cuando hay que corregir», diseño D (la acción pasa al menú «⋮», sin botón en la fila).

**Como** administradora **quiero** que la tabla «Comprobantes de hoy» no se vea desordenada cuando un comprobante fue rechazado por
SIFEN, **para** leer la lista sin que una fila sea más alta que las demás, y corregir desde el menú de esa fila.

## Qué pasa hoy

- La fila de un comprobante que requiere atención apila la pastilla «Requiere atención» y un botón «Corregir y reenviar»
  en la celda Estado, así que mide más que las demás y la tabla se ve despareja. En el celular la tarjeta también crece.

## Criterios de aceptación

1. **Sin botón en la fila.** En la tabla (escritorio) y en las tarjetas (celular) de «Comprobantes de hoy» ya no hay botón
   «Corregir y reenviar». La fila de un comprobante que requiere atención solo lleva la pastilla «Requiere atención» y mide
   lo mismo que las demás.
2. **Acción en el menú.** El menú «⋮» de esa fila tiene «Corregir y reenviar» como **primera** opción (con acento rojo e
   ícono de reintento), antes de «Enviar por WhatsApp». Al elegirla se abre el mismo formulario de corrección de siempre
   («Corregir y reenviar — Comprobante #N»).
3. **Solo cuando corresponde.** Los comprobantes aprobados, en proceso o anulados no tienen esa opción en el menú: solo los
   emitidos que requieren atención.
4. **Lo demás no cambia.** La pastilla y el chip «N requieren atención» del encabezado, las columnas, las demás opciones del
   menú, el historial de comprobantes (que conserva su botón) y el detalle del comprobante siguen igual.

## Fuera de alcance

- Mostrar el motivo del rechazo en la tabla (la lista no lo trae).
- Cambiar la fecha, las columnas o el botón «Actualizar».

## Verificación

- Playwright `hu-147-tabla-hoy-corregir-en-menu.spec.ts` (criterios 1 a 4).
