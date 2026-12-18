# HU-87 — «Qué se reserva» en dos secciones: Servicios y Profesionales

> **Reemplazada en parte por [HU-91](HU-91-reservas-online-categorias-lista-y-detalle.md):** la sección
> «Profesionales» sigue tal cual está acá; la sección «Servicios» (categorías plegables) pasó a ser una lista de
> categorías con su detalle. (HU-89, el asistente de 3 pasos, la había reemplazado y fue a su vez reemplazada.)

**Como** administradora del salón, **quiero** configurar qué se puede reservar online en dos secciones
claras («Servicios» y «Profesionales») **para** entender de un vistazo qué ofrezco y quién lo hace, aunque
tenga muchos servicios y muchas profesionales.

Mockups: opción B de https://claude.ai/artifact/NhzBAiqYPczKpqXw46w21M. Disparador: en Configuración →
Reservas online → «Qué se reserva» los servicios eran una lista plana de casillas y cada profesional tenía
su propio desplegable «Servicios que hace»; con muchos datos no se veía quién hacía qué.

## Contexto

Es solo presentación: se guardan los mismos datos y con el mismo botón «Guardar» de la pantalla (no hay
cambios en el backend ni en la API). Quedan igual las reglas del servidor: una profesional marcada como
«se puede elegir online» necesita al menos un servicio, y un servicio que deja de ofrecerse deja de ser
hecho por todas.

## Criterios de aceptación

1. **Dos secciones.** Dentro de «Qué se puede reservar» hay un selector «Servicios | Profesionales».
   «Servicios» muestra cuántos se ofrecen del total («1 de 3») y «Profesionales» cuántas hay.
2. **Servicios agrupados por categoría.** Los servicios aparecen agrupados por categoría (los que no la
   tienen, en «Sin categoría»), cada grupo plegable y con «X de Y ofrecidos». Con 10 servicios o menos
   todos los grupos están abiertos; con más, solo el primero.
3. **Marcar en bloque.** Cada categoría tiene «Todos» y «Ninguno», y arriba hay un «Todos» / «Ninguno»
   general que actúa sobre lo que se está viendo (respeta la búsqueda).
4. **Buscar y filtrar.** Un buscador de servicios y el interruptor «Solo los que se ofrecen» reducen la
   lista; mientras se busca o se filtra, los grupos con resultados se abren solos. Sin resultados se avisa.
5. **Profesionales: lista y detalle.** «Profesionales» muestra a la izquierda la lista (foto, nombre, «Hace
   X de Y servicios», aviso «Sin horario» y el interruptor «Se puede elegir online») y a la derecha el
   detalle de la elegida. Hay un buscador de profesionales.
6. **Servicios de una profesional por categoría.** El detalle muestra, agrupados por categoría, solo los
   servicios que se ofrecen online; tiene «Todos» / «Ninguno», «Todos» por categoría y un buscador. Si la
   profesional no está marcada se explica cómo activarla; si no se ofrece ningún servicio se avisa y se
   ofrece ir a «Servicios».
7. **Copiar de otra profesional.** «Copiar de otra profesional» le pone los mismos servicios que a la
   elegida (solo los que se ofrecen).
8. **Lo que no se ofrece no aparece.** Un aviso al pie dice cuántos servicios no se ofrecen online y por
   eso no se muestran, con un enlace «Ir a «Servicios»». Si se deja de ofrecer un servicio, desaparece de
   todas las profesionales.
9. **Se guarda como antes.** Todo se guarda con el «Guardar» de la pantalla: los cambios se conservan al
   recargar, «Descartar» los deshace y, si el servidor rechaza (profesional sin servicio), la pantalla
   vuelve a «Qué se reserva» y avisa.
10. **Móvil y pantallas angostas.** Debajo de 1280 px de ancho (celular, tableta o ventana angosta)
    «Profesionales» son dos pasos: la lista y, al elegir una, su detalle con un botón «‹ Profesionales»
    para volver. Desde 1280 px se ven la lista y el detalle lado a lado.
11. **Tema oscuro.** Las dos secciones se leen en el tema oscuro (texto y fondos con contraste).
