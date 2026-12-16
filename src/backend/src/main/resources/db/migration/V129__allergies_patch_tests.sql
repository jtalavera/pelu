-- ── V129: alergias y test de parche (Épica B, B4a · HU-FTE-06) ──────────────────────────────────
-- Son datos de salud de las clientas del salón (RT-08): se auditan las ediciones (AuditLogFilter), no se exportan,
-- no los ve el asistente ni salen en emails/WhatsApp. El texto de consentimiento y la retención se revisan con
-- asesoría legal antes del lanzamiento.
-- client_allergy_profile: una fila por clienta (lista rápida separada por comas + texto libre ≤ 500 + fecha de relevamiento).
-- client_patch_tests: SOLO SE AGREGAN; un error se marca «cargado por error» con motivo (voided_*), no se borra.
-- services.requires_patch_test: «Requiere test de parche vigente».
-- technical_settings: vigencia en meses (6 por defecto) y bloqueo opcional con test positivo.

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'client_allergy_profile') AND type = N'U')
BEGIN
  CREATE TABLE client_allergy_profile (
    client_id           BIGINT        NOT NULL PRIMARY KEY,
    tenant_id           BIGINT        NOT NULL,
    allergens           VARCHAR(200)  NOT NULL CONSTRAINT df_allergy_allergens DEFAULT '',
    notes               NVARCHAR(500) NULL,
    surveyed_on         DATE          NULL,
    updated_at          DATETIME2     NOT NULL,
    updated_by_user_id  BIGINT        NULL,
    CONSTRAINT fk_allergy_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
    CONSTRAINT fk_allergy_client FOREIGN KEY (client_id) REFERENCES clients(id)
  );
  CREATE INDEX ix_allergy_tenant ON client_allergy_profile(tenant_id);
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'client_patch_tests') AND type = N'U')
BEGIN
  CREATE TABLE client_patch_tests (
    id                  BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id           BIGINT        NOT NULL,
    client_id           BIGINT        NOT NULL,
    performed_on        DATE          NOT NULL,
    product             NVARCHAR(120) NOT NULL,
    result              VARCHAR(10)   NOT NULL,
    notes               NVARCHAR(500) NULL,
    created_at          DATETIME2     NOT NULL,
    created_by_user_id  BIGINT        NULL,
    voided_at           DATETIME2     NULL,
    voided_by_user_id   BIGINT        NULL,
    void_reason         NVARCHAR(300) NULL,
    CONSTRAINT fk_patch_tests_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
    CONSTRAINT fk_patch_tests_client FOREIGN KEY (client_id) REFERENCES clients(id)
  );
  CREATE INDEX ix_patch_tests_client ON client_patch_tests(tenant_id, client_id, performed_on);
END;

IF COL_LENGTH('services', 'requires_patch_test') IS NULL
  ALTER TABLE services ADD requires_patch_test BIT NOT NULL CONSTRAINT df_services_requires_patch DEFAULT 0;

IF COL_LENGTH('technical_settings', 'patch_validity_months') IS NULL
  ALTER TABLE technical_settings ADD patch_validity_months INT NOT NULL CONSTRAINT df_tsettings_patch_months DEFAULT 6;
IF COL_LENGTH('technical_settings', 'block_on_positive_patch') IS NULL
  ALTER TABLE technical_settings ADD block_on_positive_patch BIT NOT NULL CONSTRAINT df_tsettings_patch_block DEFAULT 0;
