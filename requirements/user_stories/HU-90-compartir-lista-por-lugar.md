# HU-90 — Reservas online › Compartir: una sola lista, un lugar por fila

> **Presentación actualizada por [HU-93](HU-93-compartir-tabla-alineada.md):** la lista pasó a una tabla alineada y
> las acciones secundarias de cada fila (texto de bio, mensaje de WhatsApp, descargar QR, cartel) ahora están en su menú «⋯».

**Como** administradora del salón, **quiero** ver en «Compartir» una sola lista donde cada lugar (Instagram,
WhatsApp, el cartel del local, Google, Facebook, TikTok) tenga su enlace, cuántas reservas trajo y su propia
acción **para** no tener que bajar hasta el final de la pantalla para ver los resultados ni buscar entre cuatro
tarjetas qué copiar.

Mockups: opción A de https://claude.ai/artifact/2S3P3jfbKAkeq5kU34wAsM. Disparador: la pestaña tenía las
tarjetas «Texto para la biografía de Instagram», «Mensaje para WhatsApp», «Enlaces para compartir» y el QR, y la
tabla «Reservas por origen» quedaba escondida al final.

## Contexto

Es solo presentación: se leen los mismos datos de siempre (`GET /api/booking/share` y el QR), sin cambios en el
backend ni en la API. Reemplaza la tabla «Reservas por origen» de HU-86 (criterio 5): los conteos pasan a
cada fila de la lista, con el total arriba.

## Criterios de aceptación

1. **Una sola lista.** «Compartir» muestra una lista con una fila por lugar, en este orden: Instagram,
   WhatsApp, Cartel o local, Google, Facebook, TikTok. Cada fila muestra el nombre y su enlace con su propio
   `?c=`. Ya no hay tarjetas sueltas de textos, de enlaces ni de QR, ni la tabla «Reservas por origen».
2. **Resultados a la vista.** Arriba de la lista está el total de reservas de los últimos 30 días, y cada fila
   muestra las suyas (con una barra en pantallas anchas): se ven sin bajar al final de la pantalla.
3. **Reservas por fila.** Cada fila dice cuántas reservas trajo su enlace; si no trajo ninguna dice «Sin
   reservas todavía». Las reservas que llegaron por el enlace directo (sin origen) aparecen en una nota al pie
   de la lista cuando las hay, y no aparece nada si no hay.
4. **Copiar el enlace de cada lugar.** «Copiar enlace» copia exactamente el enlace de esa fila y pasa a
   «¡Copiado!»; los demás botones no cambian.
5. **Instagram.** «Texto para la bio» abre debajo de la fila el texto sugerido (con el enlace de Instagram),
   con «Copiar texto»; «Cerrar» lo oculta.
6. **WhatsApp.** «Mensaje de WhatsApp» abre debajo de su fila el mensaje, con «Copiar texto» y «Compartir por
   WhatsApp» (abre wa.me con el mensaje listo; nunca usa la API de WhatsApp). Solo hay un texto abierto a la vez.
7. **Cartel del local.** La fila del cartel muestra el QR, «Descargar QR» baja el PNG y «Cartel» abre la vista
   para imprimir con el nombre del salón, el QR y la dirección.
8. **Sin reservas todavía.** Si ningún enlace trajo reservas, un aviso lo dice arriba de la lista y cada fila
   muestra «Sin reservas todavía»; el total es 0.
9. **Móvil.** En un teléfono (390 px) la lista no tiene scroll horizontal y todos los botones miden al menos
   44 px de alto.
10. **Tema oscuro.** En tema oscuro el total, los nombres, los enlaces y los botones se leen.

## Fuera de alcance

- Cambiar los textos sugeridos, los enlaces con origen, el QR o la vista para imprimir (RSV-10).
- Cambiar cómo se cuentan las reservas por origen (backend).
