-- ── V128: registro técnico de la visita (Épica B, B1a) ──────────────────────────────────────────
-- service_categories.technical_template: plantilla del registro técnico de la categoría (COLOR, LIBRE, …); NULL = sin registro.
-- technical_entries: un registro por (ficha, servicio, profesional). SIN client_id: la clienta de una ficha abierta puede
--   cambiar, así que el historial se consulta por service_records.client_id. Sin montos (RT-10).
-- technical_settings: una fila por salón con «Avisar si falta el registro técnico antes de cobrar» (apagado por defecto).
-- audit_log.detail: el motivo de la corrección de una ficha cobrada (RT-08).

IF COL_LENGTH('service_categories', 'technical_template') IS NULL
  ALTER TABLE service_categories ADD technical_template VARCHAR(16) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'technical_entries') AND type = N'U')
BEGIN
  CREATE TABLE technical_entries (
    id                  BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id           BIGINT        NOT NULL,
    service_record_id   BIGINT        NOT NULL,
    salon_service_id    BIGINT        NOT NULL,
    professional_id     BIGINT        NOT NULL,
    template            VARCHAR(16)   NOT NULL,
    schema_version      INT           NOT NULL CONSTRAINT df_technical_entries_version DEFAULT 1,
    values_json         NVARCHAR(MAX) NOT NULL,
    based_on_entry_id   BIGINT        NULL,
    created_at          DATETIME2     NOT NULL,
    created_by_user_id  BIGINT        NULL,
    updated_at          DATETIME2     NOT NULL,
    updated_by_user_id  BIGINT        NULL,
    CONSTRAINT fk_technical_entries_tenant       FOREIGN KEY (tenant_id)         REFERENCES tenants(id),
    CONSTRAINT fk_technical_entries_record       FOREIGN KEY (service_record_id) REFERENCES service_records(id),
    CONSTRAINT fk_technical_entries_service      FOREIGN KEY (salon_service_id)  REFERENCES services(id),
    CONSTRAINT fk_technical_entries_professional FOREIGN KEY (professional_id)   REFERENCES professionals(id)
  );
  CREATE UNIQUE INDEX ux_technical_entries_key ON technical_entries(service_record_id, salon_service_id, professional_id);
  CREATE INDEX ix_technical_entries_tenant ON technical_entries(tenant_id);
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'technical_settings') AND type = N'U')
BEGIN
  CREATE TABLE technical_settings (
    tenant_id           BIGINT    NOT NULL PRIMARY KEY,
    warn_before_charge  BIT       NOT NULL CONSTRAINT df_technical_settings_warn DEFAULT 0,
    updated_at          DATETIME2 NOT NULL,
    CONSTRAINT fk_technical_settings_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
END;

IF COL_LENGTH('audit_log', 'detail') IS NULL
  ALTER TABLE audit_log ADD detail VARCHAR(500) NULL;
