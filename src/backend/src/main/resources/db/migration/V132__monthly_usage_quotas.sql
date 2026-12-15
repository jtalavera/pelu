-- ── V132: cupos mensuales por salón (WhatsApp y facturas) ──────────────────────────────────────
-- usage_quota_config: una sola fila (id = 1) con el cupo por defecto de cada salón y el % de aviso previo.
--   whatsapp_monthly_per_salon: mensajes de WhatsApp aceptados por Meta al mes; al llegar se bloquea y los avisos pasan al email.
--   invoices_monthly_per_salon: facturas emitidas al mes (las anuladas cuentan); NUNCA corta la emisión: solo alerta a la plataforma.
--   0 = sin cupo.
-- tenant_usage_quota: cupo propio de un salón (NULL = usa el por defecto).

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'usage_quota_config') AND type = N'U')
BEGIN
  CREATE TABLE usage_quota_config (
    id                          INT          NOT NULL PRIMARY KEY,
    whatsapp_monthly_per_salon  INT          NOT NULL CONSTRAINT df_quota_cfg_whatsapp DEFAULT 500,
    invoices_monthly_per_salon  INT          NOT NULL CONSTRAINT df_quota_cfg_invoices DEFAULT 0,
    warn_percent                INT          NOT NULL CONSTRAINT df_quota_cfg_warn DEFAULT 80,
    updated_at                  DATETIME2    NOT NULL
  );
  EXEC('INSERT INTO usage_quota_config (id, updated_at) VALUES (1, SYSUTCDATETIME())');
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'tenant_usage_quota') AND type = N'U')
BEGIN
  CREATE TABLE tenant_usage_quota (
    tenant_id                  BIGINT       NOT NULL PRIMARY KEY,
    whatsapp_monthly_limit     INT          NULL,
    invoices_monthly_limit     INT          NULL,
    updated_at                 DATETIME2    NOT NULL,
    CONSTRAINT fk_tenant_usage_quota_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
END;
