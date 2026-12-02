# Ficha técnica y fórmulas (Épica B)

Especificación: `requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md` (HU-FTE-01…04 y 06; diseño técnico §7). Esta página
resume lo que ya está implementado, incremento por incremento.

## Estado

| Incremento | Contenido | Estado |
| ---------- | --------- | ------ |
| **B0** | Flag `TECHNICAL_RECORD`, `TechnicalRecordAccess`, rutas en la lista blanca | Implementado (V127) |
| B1 | HU-FTE-01 con plantillas **Color y Libre** | Pendiente |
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
