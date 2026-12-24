# Ficha técnica y fórmulas (Épica B)

Especificación: `requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md` (HU-FTE-01…04 y 06; diseño técnico §7). Esta página
resume lo que ya está implementado, incremento por incremento.

## Estado

| Incremento | Contenido | Estado |
| ---------- | --------- | ------ |
| **B0** | Flag `TECHNICAL_RECORD`, `TechnicalRecordAccess`, rutas en la lista blanca | Implementado (V127) |
| **B1a** | HU-FTE-01 con plantillas **Color y Libre**: backend (API) | Implementado (V128) |
| **B1b** | HU-FTE-01: las pantallas (Configuración → Catálogo, la ficha, el aviso antes de cobrar) | Implementado (solo frontend) |
| **B2a** | HU-FTE-02 y 03: fórmula de color estructurada (esquema), historial de la clienta y base validada — backend | Implementado (sin migración) |
| **B2b** | HU-FTE-02 y 03: la pantalla de la fórmula (bloques, totales, «Usar la fórmula de la última visita», «Ver historial») | Implementado (frontend + `clientId` en la vista del registro) |
| **B3** | HU-FTE-04: historial técnico en la pestaña «Ficha técnica» de la clienta | Implementado (endpoint paginado + sección en `ClientTechnicalSheetForm`) |
| **B4a** | HU-FTE-06: alergias, tests de parche, alertas, ajustes y bloqueo (backend, V129) | **Retirado en HU-135** (el código se quitó; las tablas quedan sin uso) |
| **B4b** | HU-FTE-06: pantalla — alergias y tests en la pestaña «Ficha técnica», ajustes, banners con «Entendido» e ícono del calendario | **Retirado en HU-135** |
| B3 | HU-FTE-04 (historial en la ficha de la clienta) | Pendiente |
| B4 | HU-FTE-06 (alergias y test de parche) | **Retirado en HU-135** |
| **B5** | HU-FTE-01: plantillas Barbería, Uñas, Tratamiento y Spa (esquema en el servidor y campos en la pantalla) | Implementado (sin migración) |

## Piezas de B0 (esqueleto detrás del flag)

- **Flag `TECHNICAL_RECORD`** (migración **V127**; en `e2e` lo siembra `FemmeDataInitializer`, porque Flyway está apagado): nace **apagado globalmente**. Valor efectivo = global ∧ tier ∧ tenant, como el resto
  (`FeatureFlagService`); una administradora de plataforma lo habilita por tier o por salón.
- **`TechnicalRecordAccess`** (`com.cursorpoc.backend.technical`): `FLAG`, `isEnabled(tenantId)` y `requireEnabled(principal)` → devuelve el salón de quien llama, o `401 UNAUTHORIZED`, `403 FORBIDDEN` (sin salón) o
  **`403 TECHNICAL_RECORD_DISABLED`** con el flag apagado. A diferencia de las reservas online, la ficha técnica la usa también la profesional —y una sesión por PIN de un dispositivo compartido—, así que pasa
  cualquier usuario de un salón; qué rutas alcanza cada rol lo decide `ProfessionalAccessPolicy` y qué filas puede editar, los controladores.
- **Rutas en la lista blanca de la profesional y de la sesión por PIN** (`ProfessionalAccessPolicy`): `GET /api/technical-record/access`, `/api/service-records/{id}/technical-entries/**` y
  `GET /api/clients/{id}/technical-entries`. Las plantillas del salón (`/api/settings/technical-templates`) quedan **solo para la administradora** (denegadas por defecto). Las rutas del registro llegan con B1 y B3:
  hasta entonces la lista blanca solo deja pasar a la política.
- **`GET /api/technical-record/access`** (`TechnicalRecordController`): `{ "enabled": true }` con el flag encendido y `403 TECHNICAL_RECORD_DISABLED` apagado. Es el esqueleto que prueba el flag de punta a punta;
  el frontend usa `useFeatureFlag("TECHNICAL_RECORD")` (el flag sale en `/api/feature-flags`).
- **Pruebas**: `TechnicalRecordAccessTest` (6), `ProfessionalAccessPolicyTest` (rutas permitidas y denegadas, también con PIN), `hu-fte-00-esqueleto-ficha-tecnica.spec.ts` (6: el flag existe y nace apagado; el valor
  efectivo es global ∧ salón; la profesional y la sesión por PIN; sin sesión; las plantillas solo de la administradora) y `mt-isolation/mt-ficha-tecnica.spec.ts` (el flag es de cada salón).

## Piezas de B1a (HU-FTE-01: registro técnico de la visita, backend)

- **Migración V128**: `service_categories.technical_template`, `technical_entries` (una fila por **ficha + servicio + profesional**, índice único; **sin `client_id`**: la clienta de una ficha abierta puede cambiar, el historial
  se consulta por `service_records.client_id`; sin montos), `technical_settings` (una fila por salón con «Avisar si falta el registro técnico antes de cobrar», apagado por defecto) y `audit_log.detail` (el motivo de una corrección, RT-08).
  *Diferencia con la spec*: `technical_settings` se crea acá (la necesita el criterio 8) y la migración de B4 le agregará la vigencia y el bloqueo.
- **Plantillas** (`TechnicalTemplate`): Color, Barbería, Uñas, Tratamiento, Spa y Libre; las seis están disponibles desde B5 (`400 TECHNICAL_TEMPLATE_NOT_AVAILABLE` queda como defensa si alguna se deshabilita).
  Un nombre de categoría propone una plantilla disponible («Coloración» → Color); sin coincidencia, nada.
- **Esquema v1** (`TechnicalEntrySchema`, `schemaVersion` 1): todas llevan `generalNotes` (≤ 1000). **Color**: `technique` (≤ 120), `result` (≤ 120) y `rating` (1–5) —los datos generales de HU-FTE-02; los bloques de productos
  llegan con B2—. **Libre**: `notes` (≤ 2000). Los textos se recortan, los vacíos se omiten, y un campo desconocido, de otro tipo, demasiado largo o fuera de rango es **`400 TECHNICAL_ENTRY_INVALID` con el campo**
  (`{ "error": …, "field": … }`, `TechnicalExceptionHandler`). Ningún monto: un campo `price` es inválido (RT-10).
- **API de la administradora**: `GET/PUT /api/settings/technical-templates` (solo ADMIN): categorías de servicios con su plantilla y su sugerencia, las plantillas disponibles y el aviso antes de cobrar; `PUT` asigna o
  quita la plantilla de cada categoría (`CATEGORY_NOT_FOUND` 404 si es de otro salón, `TECHNICAL_TEMPLATE_CATEGORY_KIND` si es de productos) y guarda el aviso.
- **API del registro** (`TechnicalEntryController`): `GET /api/service-records/{id}/technical-entries` devuelve los **lugares** (un `slot` por servicio y profesional de la ficha cuya categoría tiene plantilla; las líneas sin
  profesional no tienen), los **registros** guardados, los **huérfanos** (registros sin servicio asociado en la ficha) y si la corrección exige motivo; `PUT` guarda **un** registro (`serviceId`, `professionalId`, `values`,
  `correctionReason`, `basedOnEntryId`) y `DELETE …/{entryId}` lo elimina. Responden con la vista actualizada. Editar o recrear las líneas de la ficha **no borra registros**: el que se queda sin servicio aparece como
  huérfano y vuelve a su lugar si el servicio vuelve.
- **Quién edita** (`TechnicalEntryService`): la **administradora** cualquier registro de una ficha abierta; en una **cobrada** solo con **motivo obligatorio** (≤ 500: `CORRECTION_REASON_REQUIRED` / `…_TOO_LONG`), que se guarda en
  `audit_log` (`technical-entries`/`correct-charged`, con el motivo en `detail`); una **anulada** conserva sus registros en solo lectura para todos (`409 SERVICE_RECORD_VOIDED`). La **profesional** edita solo los **propios**
  (`403 TECHNICAL_ENTRY_NOT_OWN`), mientras la ficha esté **abierta y sea de hoy**, y ve (de solo lectura) los de una ficha de hoy ya cobrada; una ficha de otro día es `404` para ella. Vale también con sesión por PIN.
- **Reglas del servidor**: el servicio debe estar en la ficha con esa profesional (`TECHNICAL_ENTRY_SERVICE_NOT_IN_RECORD`) y su categoría debe tener plantilla (`TECHNICAL_TEMPLATE_NOT_ASSIGNED`). Otro salón: `404` en todo.
- **Limpieza**: `SeedResetService` borra los registros y los ajustes técnicos del salón demo antes de las fichas (FK).
- **Pruebas**: `TechnicalTemplateAndSchemaTest` (9), `TechnicalEntryIntegrationTest` (21), `hu-fte-01-registro-tecnico.spec.ts` (11: plantillas, sugerencia, registro y su validación, líneas recreadas y huérfanos, profesional, sesión por PIN,
  ficha cobrada con corrección auditada, ficha anulada, Libre, flag apagado) y el caso 3 de `mt-isolation/mt-ficha-tecnica.spec.ts`.

## Piezas de B1b (HU-FTE-01: pantallas del registro técnico, frontend)

Solo frontend; el backend de B1a no cambia. Todo detrás de `useFeatureFlag("TECHNICAL_RECORD")` (con el flag apagado no se monta nada y no se llama a la API).

- **Configuración → Catálogo → Servicios** (`TechnicalTemplatesSection`): una fila por categoría de servicios con un selector «Sin registro técnico / Color / Libre» (solo las plantillas disponibles), la
  **sugerencia** por el nombre («Sugerida: Color» + botón para aceptarla, que solo rellena la elección) y el interruptor «Avisar si falta el registro técnico antes de cobrar». «Guardar» se habilita al cambiar algo y
  envía solo las categorías modificadas (`null` quita la plantilla). Solo la administradora (la profesional no ve el catálogo).
- **En la ficha de servicio** (`TechnicalRecordSection`, dentro de `ServiceRecordEditor`, también en su variante de solo lectura): un lugar por servicio y profesional con la insignia **«Falta» / «Registrado»**, un
  resumen de una línea y el botón «Cargar / Editar / Ver registro». Se recarga cuando cambian las líneas guardadas de la ficha. Los **registros sin servicio asociado** salen aparte, con «Eliminar» y confirmación
  (con motivo si la ficha está cobrada). Una ficha anulada avisa que conserva sus registros en solo lectura.
- **Formulario** (`TechnicalEntryModal`): los campos salen de la plantilla (Color: técnica, resultado, valoración 1–5 y notas generales; Libre: notas y notas generales). Valida antes de llamar al servidor con la regla
  y un ejemplo en rojo (`role="alert"`, `aria-invalid`, `aria-describedby`); si el servidor responde `TECHNICAL_ENTRY_INVALID`, el error se pone bajo el campo que nombra. En una ficha **cobrada** la administradora ve un
  aviso y el campo **«Motivo de la corrección»** obligatorio; la profesional ve esos registros de solo lectura.
- **Aviso antes de cobrar** (`TechnicalChargeGateHost` + `lib/technicalChargeGate`): `billServiceRecord` (la única puerta de cobro: Inicio, ficha, turno, Resumen) pregunta primero al *gate*. Con el interruptor
  encendido y servicios sin registro en una ficha abierta, un diálogo los lista y ofrece **«Completar el registro»** (no cobra) o **«Cobrar igual»**. Sin interruptor, sin faltantes o ante cualquier error, cobrar sigue
  sin preguntar nada. El host se monta en `AppShell` solo para la administradora.
- **Pruebas**: Vitest `TechnicalTemplatesSection` (6), `TechnicalRecordSection` (11), `TechnicalChargeGateHost` (6) y `api/technicalRecord` (3); Playwright `hu-fte-01-registro-tecnico-ui.spec.ts` (5: plantilla y sugerencia,
  «Falta»→«Registrado» con validación, «Cobrar igual» y «Completar», cobrar sin aviso, corrección de una ficha cobrada con motivo). Los criterios 5 (profesional y PIN) y 7 (anulada) siguen cubiertos por API en
  `hu-fte-01-registro-tecnico.spec.ts`. También se estabilizó `inicio-fichas-profesional.spec.ts` (esperaba un aviso idéntico al del primer guardado).

## Piezas de B2a (HU-FTE-02 y 03: fórmula de color y repetir la anterior, backend)

Sin migración: los valores siguen en `technical_entries.values_json`, y los campos nuevos de Color son opcionales, así que los registros de B1 siguen siendo válidos con la misma `schemaVersion` 1.

- **Fórmula de Color** (`TechnicalEntrySchema`): `blocks` (hasta **4**), cada uno con `zone` (`ROOT`, `LENGTHS`, `ENDS`, `TONER`, `OTHER`; `OTHER` exige `zoneName` ≤ 40 y las demás lo rechazan),
  `components` (hasta **6**), `oxidizer` y `poseMinutes` (entero 0–240). *Decisión*: el oxidante y el tiempo de pose son **por bloque** (la raíz y las puntas llevan tiempos distintos); la spec no lo fija.
  - **Componente**: producto del catálogo (`productId`) **o** texto libre (`name` ≤ 80), `tone` ≤ 40, `quantity` mayor que 0 y hasta 1000 (se redondea a 2 decimales) y `unit` `g` o `ml`.
  - **Oxidante**: `volume` 10/20/30/40 u `OTHER` (con `volumeOther` ≤ 20), `quantity`, `unit` y `ratio` opcional ≤ 20 (la proporción la calcula la pantalla y se puede sobrescribir).
  - Un campo desconocido en cualquier nivel (también `price` o `cost`: RT-10) es `400 TECHNICAL_ENTRY_INVALID` con la **ruta del campo** (`blocks[0].components[1].quantity`).
- **Producto del catálogo (criterio 3)**: debe ser un producto del salón (`kind=PRODUCT`; un servicio, uno inexistente o de otro salón es inválido en `…productId`). El servidor **guarda su nombre en ese momento**
  (`name`, ignora el que mande el cliente) y, al guardar de nuevo el mismo registro, conserva el nombre guardado aunque el producto se haya renombrado o desactivado. Un producto **desactivado** no se puede elegir de nuevo;
  uno que ya estaba en el registro sí se conserva.
- **Historial de la clienta** (`TechnicalHistoryController`): `GET /api/clients/{id}/technical-entries?template=&excludeRecordId=&limit=` (por defecto 20, máximo 100) lista los registros de las visitas anteriores de **esa
  clienta**, los más recientes primero, sin fichas anuladas ni la que se está editando; cada ítem trae la ficha, la fecha de la visita, servicio, profesional, plantilla, valores y `unavailableProductIds` (productos desactivados
  o que ya no existen, para que la pantalla los pase a texto libre). Lo leen la administradora y la profesional (ruta ya en la lista blanca de B0). Clienta de otro salón o inexistente: `404 CLIENT_NOT_FOUND`.
  *Lo reutiliza B3 (historial en la ficha de la clienta).*
- **Base de la copia (HU-FTE-03 criterio 6)**: `basedOnEntryId` debe ser un registro de **la misma clienta y la misma plantilla** de la ficha (`400 TECHNICAL_ENTRY_BASE_INVALID` si no). Una base ya guardada se **conserva**
  aunque la ficha cambie de clienta; solo una base nueva se valida.
- **Pruebas**: `TechnicalTemplateAndSchemaTest` (+8: límites, zonas, componentes, producto, instantánea, oxidante y pose), `TechnicalEntryIntegrationTest` (+7: instantánea ante renombre/desactivación, producto ajeno o servicio,
  historial ordenado y filtrado, productos no disponibles, otro salón, base de la misma clienta y plantilla), `hu-fte-02-03-formula-color.spec.ts` (7) y el caso 5 de `mt-isolation/mt-ficha-tecnica.spec.ts`.

## Piezas de B2b (HU-FTE-02 y 03: pantalla de la fórmula de color y repetir la anterior, frontend)

Detrás del flag `TECHNICAL_RECORD`. Único cambio de backend: `RecordView` (`GET /api/service-records/{id}/technical-entries`) trae ahora **`clientId`** de la ficha, para pedir el historial de esa clienta.

- **Editor de la fórmula** (`ColorFormulaEditor`, dentro de `TechnicalEntryModal` solo para la plantilla Color, entre la valoración y las notas generales): bloques por zona (Raíz, Largos, Puntas, Matiz/Tóner u «Otra» con nombre; hasta 4),
  componentes (hasta 6) con **buscador de productos del catálogo** (`GET /api/services/page?kind=PRODUCT&active=true`, lo que se escribe se busca a los 250 ms) o **«Otro (texto libre)»**, tono, cantidad y unidad (g/ml), oxidante
  (volumen 10/20/30/40/otro, cantidad, unidad) y tiempo de pose. Un registro nuevo empieza **sin bloques** (el registro puede ser solo la técnica); «Agregar bloque» crea uno con un componente vacío.
- **Proporción**: se calcula como `1 : oxidante / suma de los componentes del bloque` y se muestra en el campo, que se puede **sobrescribir** (queda «Escrita a mano»); lo que se envía es lo que se ve.
- **Totales**: «Total por producto» suma las cantidades de todos los bloques por producto (o nombre libre) y unidad; solo informa, no toca el stock.
- **Carga en celular**: cantidades con `inputMode="decimal"` (acepta coma o punto) y el tiempo con `numeric`; todos los controles tienen 44 px de alto mínimo y nada desborda a 390 px.
- **Validación** (`lib/colorFormula`): repite los límites del servidor y nombra el error por la **misma ruta** (`blocks[0].components[1].quantity`) con la regla y un ejemplo en rojo; si el servidor devuelve una ruta de `blocks…`, el error va bajo ese campo.
- **Repetir la anterior (HU-FTE-03)**: si la clienta tiene registros Color previos (`GET /api/clients/{id}/technical-entries?template=COLOR&excludeRecordId=…`), aparecen **«Usar la fórmula de la última visita»** y **«Ver historial»**
  (cualquier visita; fecha, servicio, profesional y técnica); en la primera visita no hay botones. *Decisión*: la copia trae la **técnica y los bloques**, no el resultado, la valoración ni las notas generales (describen aquella
  visita). Todo queda editable, se guarda `basedOnEntryId` y se muestra **«Basada en la visita del dd/mm/aaaa»**; un registro ya guardado conserva su base aunque la ficha cambie de clienta. Los productos que ya no están
  (`unavailableProductIds`) vuelven como **texto libre** con su nombre y un aviso para reemplazarlos.
- **Solo lectura** (ficha cobrada para la profesional, o anulada): `ColorFormulaSummary` muestra la fórmula guardada.
- **HU-68 (criterio 9)**: con el flag encendido, la «Fórmula de color» permanente de la clienta se rotula **«Fórmula general (nota permanente)»** (con el flag apagado se conserva el rótulo original); el texto no se migra ni se borra.
- **Pruebas**: Vitest `lib/colorFormula` (9), `ColorFormulaEditor` (11) y `TechnicalEntryModal` (8); Playwright `hu-fte-02-03-formula-color-ui.spec.ts` (6: bloques, productos, oxidante, pose y totales; proporción sobrescrita y límites;
  copiar la última visita con un producto desactivado; «Ver historial»; celular; rótulo de HU-68). Los criterios 6 (misma clienta) y 10 siguen cubiertos por API en `hu-fte-02-03-formula-color.spec.ts`.

## Piezas de B3 (HU-FTE-04: historial técnico en la ficha de la clienta)

- **API**: `GET /api/clients/{clientId}/technical-entries` — sin `page` ni `size` devuelve la lista simple (la usa «Usar la fórmula de la última visita»); con ellos devuelve `PageResponse<HistoryItem>` (`page` base 0, `size` por defecto 10, máx. 100). Filtros: `template`, `professionalId`, `excludeRecordId`. Orden: la visita más nueva primero; las fichas anuladas no cuentan. Clienta de otro salón → `404 CLIENT_NOT_FOUND`. Con el módulo apagado, 404 como el resto.
- **Servicio**: `TechnicalEntryService.historyPage(...)` (y `history(...)` como su primera página).
- **Pantalla**: `ClientTechnicalHistory` se muestra bajo las notas y la «Fórmula general» dentro de `ClientTechnicalSheetForm` (pestaña `sheet`, modal del turno y página de la profesional) solo con el flag `TECHNICAL_RECORD`. Filtros de plantilla y profesional, 5 visitas por página con el `Pagination` del sistema. Solo lectura: la respuesta no lleva montos ni datos personales, y una clienta inactiva se ve igual.
- **Pruebas**: `TechnicalEntryIntegrationTest` (paginación y filtro), `ClientTechnicalHistory.test.tsx`, `e2e/tests/hu-fte-04-historial-tecnico-clienta.spec.ts` y el caso paginado de `mt-isolation/mt-ficha-tecnica.spec.ts`.
- **Pendiente para B4**: las alertas por entrada (HU-FTE-06) se sumarán a cada tarjeta.

## Piezas de B4a (HU-FTE-06: alergias y test de parche, backend) — RETIRADO en HU-135

> **Retirado (HU-135).** Todo lo que sigue en B4a y B4b se quitó del código (servidor, pantallas, pruebas y textos). Las tablas `client_allergy_profile` y `client_patch_tests` y las columnas `services.requires_patch_test`, `technical_settings.patch_validity_months` y `technical_settings.block_on_positive_patch` (V129) quedan en la base sin usarse; una migración posterior puede borrarlas. Se deja el texto como historia.

**Datos de salud (RT-08).** Se auditan las ediciones (`AuditLogFilter`, nunca el cuerpo), no hay exportación, el asistente no tiene herramientas sobre ellos y no salen en emails ni en WhatsApp. **Pendiente legal**: el texto de consentimiento y la retención se revisan con asesoría legal antes del lanzamiento; este incremento no asume ninguna norma.

- **Migración V129**: `client_allergy_profile` (una fila por clienta), `client_patch_tests` (solo se agregan; `voided_*` para «cargado por error»), `services.requires_patch_test`, y en `technical_settings` `patch_validity_months` (6) y `block_on_positive_patch` (apagado).
- **API** (flag `TECHNICAL_RECORD`; administradora y profesional; la clienta de otro salón es `404 CLIENT_NOT_FOUND`):
  - `GET|PUT /api/clients/{id}/allergies` — lista rápida `PPD, AMMONIA, LATEX, ACRYLIC, FRAGRANCE, OTHER`, texto ≤ 500 y fecha de relevamiento (hoy por defecto, no futura).
  - `GET|POST /api/clients/{id}/patch-tests` y `POST …/patch-tests/{testId}/void {reason}` — resultado `NEGATIVE | POSITIVE | PENDING`, producto ≤ 120, notas ≤ 500, quién lo cargó; un error queda en la lista, marcado y con motivo (`409 PATCH_TEST_ALREADY_VOIDED` si ya lo estaba).
  - `GET /api/clients/{id}/alerts` — `allergy` y `patchStatus` (`NONE`, `PENDING`, `VALID`, `EXPIRED`, `POSITIVE`) con la vigencia del salón. El estado lo da el último test **concluyente** (no pendiente, no anulado): un positivo vale hasta que haya un negativo posterior.
  - `GET|PUT /api/settings/patch-tests` (solo administradora) — vigencia 1–60 meses (`PATCH_VALIDITY_INVALID`), bloqueo y los servicios que exigen test (`requiredServiceIds`, solo del propio salón: `PATCH_SERVICE_INVALID`).
- **Bloqueo** (criterio 6): con el bloqueo encendido, agregar a una ficha un servicio que exige test mientras el último test es positivo responde `409 PATCH_TEST_POSITIVE_BLOCKED`; los servicios que la ficha ya tenía no se vuelven a controlar. «Entendido» (criterio 5) es de la pantalla, no del servidor.
- **Calendario** (criterio 7): `AppointmentResponse.patchAlert` trae solo el **tipo** (`POSITIVE`, `NO_VALID_TEST`, `ALLERGY`, o `null`), calculado en lote para las clientas del rango (3 consultas en total, no una por turno). «Sin test vigente» y «positivo» solo cuentan si el servicio del turno lo exige.
- **Clienta ocasional** (criterio 8): sin alertas; cargarle datos es `409 CLIENT_GENERIC_NO_ALERTS`. Una clienta inactiva se ve, pero no se le agrega nada (`409 CLIENT_INACTIVE`).
- **Pruebas**: `PatchTestIntegrationTest` (13), `e2e/tests/hu-fte-06-alergias-test-parche-api.spec.ts` (7) y el caso 6 de `mt-isolation/mt-ficha-tecnica.spec.ts`.
- **Pendiente para B4b** (ya hecho abajo): la pantalla.

## Piezas de B4b (HU-FTE-06: alergias y test de parche, pantalla) — RETIRADO en HU-135

- **Backend mínimo**: `ServiceResponse.requiresPatchTest`, para que la ficha sepa qué servicios exigen test sin pedir los ajustes (que son solo de la administradora).
- **Pestaña «Ficha técnica»** (`ClientTechnicalSheetForm`, también el modal del turno y la página de la profesional): `ClientHealthSection` — lista rápida de alergias + detalle (≤ 500) + fecha del último relevamiento, y los tests de parche (fecha, producto, resultado, notas y quién lo cargó). Los tests solo se agregan; «Cargado por error» pide un motivo y deja la fila marcada. Errores de campo con la regla y un ejemplo, en rojo y con `role="alert"`. Una clienta inactiva se ve completa pero no se edita.
- **Banner** (`PatchAlertBanner`, no bloqueante, solo el tipo): «Alergia registrada», «Sin test de parche vigente», «Sin test de parche registrado» (criterio 10) y «Test de parche positivo». Aparece en la pestaña (alergia y positivo), en el editor de la ficha y en el detalle del turno (los estados de test solo si el servicio lo exige). No dibuja nada para la clienta ocasional, con el módulo apagado ni si la consulta falla.
- **«Entendido»** (criterio 5): en el editor de la ficha, agregar un servicio que exige test y tiene alerta abre un aviso; «Entendido» lo agrega y «No agregarlo» lo deja afuera. Sin alerta (test negativo vigente) no pregunta. El bloqueo duro sigue siendo del servidor (`409 PATCH_TEST_POSITIVE_BLOCKED`, mensaje traducido en `femme.apiErrors`).
- **Ajustes** (`PatchTestSettingsSection`, Configuración → Catálogo → Servicios, solo administradora): vigencia en meses (1–60), «Impedir servicios que requieren test cuando el último test es positivo» y la casilla «Requiere test de parche vigente» de cada servicio.
- **Calendario**: ícono ⚠ por turno según `patchAlert` (semana y día), con el tipo como texto accesible.
- **Pruebas**: Vitest (`patchTests.test.ts`, `PatchAlertBanner`, `ClientHealthSection`, `PatchTestSettingsSection`: 20) y `e2e/tests/hu-fte-06-alergias-test-parche-ui.spec.ts` (9).
- **Pendiente**: el texto de consentimiento y la retención con asesoría legal (datos de salud). El «aviso previo al cobro» de las notas de la historia no está en los criterios y queda fuera.

## Piezas de B5 (HU-FTE-01: plantillas Barbería, Uñas, Tratamiento y Spa)

Sin migración: los valores siguen guardándose como JSON por registro (`schemaVersion` 1).

- **Backend**: `TechnicalTemplate` habilita las cuatro; `TechnicalEntrySchema` las valida con una tabla plana de campos (`SIMPLE`): texto con largo máximo, lista cerrada o número entero con rango. Un campo desconocido, de otro tipo, fuera de la lista o del rango → `400 TECHNICAL_ENTRY_INVALID` con el campo. Los valores vuelven normalizados (texto recortado, vacío omitido). Todas llevan además `generalNotes` (≤ 1000).
- **Campos**:
  - Barbería: `comb` ≤ 20, `fade` (`NONE|LOW|MEDIUM|HIGH|OTHER`), `topLength` ≤ 40, `beard` ≤ 60, `products` ≤ 120, `notes` ≤ 500.
  - Uñas: `system` (`POLISH|SEMI_PERMANENT|GEL|ACRYLIC|OTHER`), `shape` ≤ 40, `length` ≤ 40, `colorBrand` ≤ 80, `design` ≤ 120, `touchUpWeeks` 1–12, `notes` ≤ 500.
  - Tratamiento: `product` ≤ 80, `poseMinutes` 0–240, `temperature` ≤ 20, `notes` ≤ 500.
  - Spa: `zone` ≤ 80, `method` ≤ 80 (la «técnica»; no se llama `technique` para no repetir el campo de Color), `pressure` (`SOFT|MEDIUM|FIRM`), `products` ≤ 120, `contraindications` ≤ 200, `notes` ≤ 500.
  - La especificación no fija el tipo de «forma» y «largo» de Uñas: se tomaron como texto ≤ 40; los largos de `notes` (≤ 500) tampoco los fija.
- **Sugerencia por nombre** (`suggestionFor`): «Barbería», «Uñas/Manicura/Pedicura», «Tratamiento/Keratina/Botox» y «Spa/Masaje/Facial» proponen su plantilla.
- **Frontend**: `technicalFields()` agrega los tipos de campo `select` (opciones traducidas en `femme.technical.entry.option.<campo>.<OPCIÓN>`) e `integer` (rango y ejemplo en rojo, sin llamar al servidor). `TechnicalEntryModal` los dibuja; en solo lectura muestra la etiqueta de la opción, no el código.
- **Pruebas**: `TechnicalTemplateAndSchemaTest`, `TechnicalEntryModal.test.tsx` y `e2e/tests/hu-fte-01-plantillas-otros-rubros.spec.ts` (API por plantilla + pantallas).

## RT-09 (tours guiados de las pantallas nuevas)

- **Ficha técnica de la clienta** (`/app/clients/:id/technical-sheet`): tour `client-technical-sheet` (encabezado, notas y fórmula, historial técnico; los pasos de las secciones solo existen con `TECHNICAL_RECORD`).
- **Ficha de la clienta**: paso «Consentimiento de WhatsApp» (`client-detail-whatsapp`) en el tour `client-detail`.
- **Hoy**: paso «Solicitudes online» (`online-requests`) en el tour `dashboard`; solo aparece si hay solicitudes que mostrar.
- Prueba: `e2e/tests/rt-09-tours-ficha-tecnica-y-solicitudes.spec.ts`. La pantalla de WhatsApp de la plataforma no tiene tour (ninguna pantalla de la plataforma lo tiene).
