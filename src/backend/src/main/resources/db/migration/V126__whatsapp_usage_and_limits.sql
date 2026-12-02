-- ── V126: consumo, topes y salud del número de WhatsApp (HU-WAP-08, C5a) ────────────────────────
-- whatsapp_usage_daily: mensajes ENVIADOS por salón, día (hora de Asunción) y finalidad (OTP | BOOKING | REMINDER | OTHER).
-- whatsapp_platform_config: una sola fila (id = 1) con el corte de emergencia y los topes que fija la plataforma.
-- whatsapp_number_health: una sola fila (id = 1) con lo que Meta avisó de la calidad y el límite de mensajería del número.
-- booking_otp.ip_hash: HMAC de la IP que pidió el código (detección de abuso, criterio 7); nunca la IP en claro.

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'whatsapp_usage_daily') AND type = N'U')
BEGIN
  CREATE TABLE whatsapp_usage_daily (
    id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id   BIGINT      NOT NULL,
    usage_date  DATE        NOT NULL,
    purpose     VARCHAR(32) NOT NULL,
    messages    INT         NOT NULL CONSTRAINT df_whatsapp_usage_messages DEFAULT 0,
    CONSTRAINT fk_whatsapp_usage_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
  CREATE UNIQUE INDEX ux_whatsapp_usage_daily ON whatsapp_usage_daily(tenant_id, usage_date, purpose);
  CREATE INDEX ix_whatsapp_usage_date ON whatsapp_usage_daily(usage_date);
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'whatsapp_platform_config') AND type = N'U')
BEGIN
  CREATE TABLE whatsapp_platform_config (
    id                              INT          NOT NULL PRIMARY KEY,
    emergency_off                   BIT          NOT NULL CONSTRAINT df_whatsapp_cfg_off DEFAULT 0,
    emergency_off_at                DATETIME2    NULL,
    otp_per_salon_per_day           INT          NOT NULL CONSTRAINT df_whatsapp_cfg_otp_salon DEFAULT 100,
    otp_global_per_day              INT          NOT NULL CONSTRAINT df_whatsapp_cfg_otp_global DEFAULT 1000,
    messages_global_per_day         INT          NOT NULL CONSTRAINT df_whatsapp_cfg_msg_global DEFAULT 10000,
    reminders_alert_per_salon_day   INT          NOT NULL CONSTRAINT df_whatsapp_cfg_reminders DEFAULT 300,
    abuse_phones_per_ip_per_hour    INT          NOT NULL CONSTRAINT df_whatsapp_cfg_abuse_ip DEFAULT 8,
    abuse_phones_per_salon_per_hour INT          NOT NULL CONSTRAINT df_whatsapp_cfg_abuse_salon DEFAULT 30,
    failure_rate_min_messages       INT          NOT NULL CONSTRAINT df_whatsapp_cfg_fail_min DEFAULT 20,
    failure_rate_percent            INT          NOT NULL CONSTRAINT df_whatsapp_cfg_fail_pct DEFAULT 30,
    updated_at                      DATETIME2    NOT NULL
  );
  EXEC('INSERT INTO whatsapp_platform_config (id, updated_at) VALUES (1, SYSUTCDATETIME())');
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'whatsapp_number_health') AND type = N'U')
BEGIN
  CREATE TABLE whatsapp_number_health (
    id               INT          NOT NULL PRIMARY KEY,
    quality          VARCHAR(16)  NOT NULL CONSTRAINT df_whatsapp_health_quality DEFAULT 'UNKNOWN',
    messaging_limit  VARCHAR(32)  NULL,
    last_event       VARCHAR(64)  NULL,
    updated_at       DATETIME2    NULL
  );
  EXEC('INSERT INTO whatsapp_number_health (id) VALUES (1)');
END;

IF COL_LENGTH('booking_otp', 'ip_hash') IS NULL
  ALTER TABLE booking_otp ADD ip_hash VARCHAR(64) NULL;
