# HU-83 · Datos fiscales del negocio editables desde el administrador de tenants

**Como** dueña de Flowbit (Platform Admin)
**quiero** ver y cambiar el RUC, el tipo de contribuyente, la actividad económica y la ubicación fiscal de un salón desde el diálogo «Editar tenant»
**para** corregir esos datos sin tener que entrar al salón con «Abrir como administrador», y dejando constancia de quién los cambió y por qué.

## Contexto

Desde HU-82 el administrador del salón ve esos datos bloqueados; solo la plataforma puede cambiarlos. Hasta ahora el único camino era
entrar al salón («Abrir como administrador») y guardar Configuración → Negocio. Mockups: opción B («Resumen + diálogo aparte con motivo»,
https://claude.ai/artifact/TtDMVfq17hC7smRxGX49LD).

## Criterios de aceptación

1. **Resumen de solo lectura.** En «Editar tenant» hay un bloque «Datos fiscales» con RUC, tipo de contribuyente, actividad económica
   (código y descripción) y departamento · ciudad. Lo que falta se muestra como «Sin completar». Un botón «Editar datos fiscales» abre el
   diálogo de edición; el bloque no tiene campos editables.
2. **Último cambio.** Si los datos ya se cambiaron desde acá, el bloque muestra «Último cambio: fecha por email».
3. **Edición.** El diálogo «Datos fiscales · {salón}» trae los valores actuales, deja cambiarlos (RUC, tipo, actividad, departamento y
   ciudad con buscador) y un «Motivo del cambio» opcional de hasta 500 caracteres. Al guardar, el resumen se actualiza y el salón ve los
   nuevos valores (siguen bloqueados para su administrador).
4. **Validación.** Un RUC mal formado se rechaza en el campo, con la regla y un ejemplo (`80000005-6`), sin llamar al servidor. Un motivo
   de más de 500 caracteres se rechaza con `FISCAL_REASON_TOO_LONG`.
5. **Auditoría.** Cada cambio real queda en la auditoría del salón a nombre del Platform Admin (operación «Modificó los datos fiscales de
   un negocio») con el motivo; el motivo solo lo ve la vista de plataforma, no el salón. Guardar sin cambiar nada no deja rastro.
6. **Solo la plataforma.** `GET/PUT /api/platform/tenants/{id}/fiscal-data` y su buscador de localidades responden 403 sin sesión y al
   administrador del salón.
7. **Idiomas y temas.** Textos y errores en es/en; colores del sistema de diseño en claro y oscuro; en móvil el diálogo ocupa el ancho.
