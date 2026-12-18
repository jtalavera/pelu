# HU-86 — Tablas y estados con un solo formato

**Como** administrador del salón o de la plataforma, **quiero** que todas las tablas y todos los
estados se vean igual en cada pantalla **para** leer la información sin reaprender cada tabla ni
dudar de qué significa cada color.

Mockups: opción A («tabla estándar») de https://claude.ai/artifact/Ri4rWFVfTdxPnqhJG1T2Ta. Disparador:
la lista «Aprobadas» de Configuración → SIFEN → «Numeración inutilizada» tenía una columna de acción
vacía y la respuesta de SIFEN ocupaba varias líneas por fila.

## Contexto

Convivían dos componentes de estado (`StatusBadge` de 10 px y `Badge` de 12 px) y cada pantalla le
asignaba colores por su cuenta; algunas tablas usaban el `DataTable` del sistema de diseño y otras
una `<table>` propia o una grilla.

## Criterios de aceptación

1. **«Aprobadas» en una línea.** La pestaña «Aprobadas» muestra las columnas Documento, Estado,
   Respuesta de SIFEN y Fecha, sin columna de acción vacía, y cada fila ocupa una sola línea (la
   respuesta larga se corta con puntos suspensivos y se lee completa al pasar el cursor).
   En las pestañas con acciones («Enviar a SIFEN», «⋯») el plazo o la fecha va debajo del estado, en
   vez de una columna propia, y la tabla cabe en su caja sin desplazamiento horizontal.
2. **Un solo estado, cinco tonos.** Todos los estados son la misma forma (punto de color + texto en
   negrita) y usan cinco tonos: verde (aprobado/activo), ámbar (pendiente), rojo (rechazado/falla),
   turquesa (en curso/en cola) y gris (resuelto/anulado/inactivo). En la numeración inutilizada:
   pendiente de envío = ámbar, rechazada = rojo, aprobada = verde, resuelta a mano = gris.
3. **Mismo formato en la plataforma.** «Cupos mensuales» usa la tabla estándar del sistema de
   diseño (encabezado en mayúsculas pequeñas, filas de 44 px) y muestra el consumo con el mismo estado:
   «Sin cupo» = gris, «Dentro del cupo» = verde. Las filas conservan su marca `data-over`.
4. **Móvil.** Debajo de 640 px las filas pasan a tarjetas cortas (numeración inutilizada y cupos).
5. **Reservas online → Compartir.** Las reservas por origen se muestran en la tabla estándar
   (Origen / Reservas) con una fila de total.
   *(Reemplazado por HU-90: los conteos pasan a cada fila de la lista de «Compartir».)*
6. **Tema oscuro.** Los estados y la tabla se leen en el tema oscuro: el texto del estado nunca
   tiene el mismo color que su fondo.

7. **El menú de Configuración no se mueve.** La lista de secciones queda en el mismo lugar al abrir
   cada sección. Antes se corría hacia un lado porque «Reservas online» usaba una página más ancha
   que las demás y porque la barra de desplazamiento aparece en las secciones largas y no en las
   cortas. Ahora todas las secciones tienen el mismo ancho y la pantalla reserva el lugar de la barra.

## Fuera de alcance (a proponer aparte)

- «Integración con Stock» conserva su tabla propia porque cada fila despliega un historial, algo que
  el `DataTable` aún no soporta; solo adopta el estado unificado.
- El listado de categorías/servicios del Catálogo conserva su diseño de filas con tarjeta; solo
  adopta el estado unificado.

## Cambios de color visibles

«Anulada» pasa de rojo a gris; «Caja abierta» de ámbar a verde; «Caja cerrada» de verde a gris;
«WhatsApp pausado» de rojo a ámbar; el estado pasa de 10 px a 12 px.
