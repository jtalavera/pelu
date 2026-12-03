# Ficha técnica y fórmulas (Épica B)

Especificación: `requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md` (HU-FTE-01…04 y 06; diseño técnico §7). Esta página
resume lo que ya está implementado, incremento por incremento.

## Estado

| Incremento | Contenido | Estado |
| ---------- | --------- | ------ |
| **B0** | Flag `TECHNICAL_RECORD`, `TechnicalRecordAccess`, rutas en la lista blanca | Implementado (V127) |
| **B1a** | HU-FTE-01 con plantillas **Color y Libre**: backend (API) | Implementado (V128) |
| **B1b** | HU-FTE-01: las pantallas (Configuración → Catálogo, la ficha, el aviso antes de cobrar) | Implementado (solo frontend) |
| B2 | HU-FTE-02 y 03 (fórmula estructurada y repetir la anterior) | Pendiente |
| B3 | HU-FTE-04 (historial en la ficha de la clienta) | Pendiente |
| B4 | HU-FTE-06 (alergias y test de parche) | Pendiente |
| B5 | Plantillas Barbería, Uñas, Tratamiento y Spa | Pendiente |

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
- **Plantillas** (`TechnicalTemplate`): Color, Barbería, Uñas, Tratamiento, Spa y Libre; **hoy solo Color y Libre están disponibles** (las otras llegan con B5: asignarlas es `400 TECHNICAL_TEMPLATE_NOT_AVAILABLE`).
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
