-- ── V135: registro de avisos por email a clientes (HU-106) ──────────────────────────────────────
-- Una fila por intento de email al cliente (recordatorio, reserva online, comprobante): a quién, para qué, cuándo y
-- cómo terminó (SENT / NOT_SENT = correo desactivado / FAILED). NO guarda el cuerpo del mensaje, solo el asunto.
-- Los avisos por WhatsApp ya tienen su registro (whatsapp_messages); la pantalla «Avisos enviados» une los dos.
-- Retención: 90 días y después se BORRA (ClientNoticeRetentionJob). Sin claves foráneas a clientes/turnos/comprobantes:
-- el registro no debe frenar ni depender del borrado de esas filas.

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'client_notice_log') AND type = N'U')
BEGIN
  CREATE TABLE client_notice_log (
    id              BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id       BIGINT        NOT NULL,
    purpose         VARCHAR(32)   NOT NULL,
    recipient       VARCHAR(320)  NOT NULL,
    subject         NVARCHAR(300) NULL,
    status          VARCHAR(16)   NOT NULL,
    error_code      VARCHAR(64)   NULL,
    client_id       BIGINT        NULL,
    appointment_id  BIGINT        NULL,
    invoice_id      BIGINT        NULL,
    created_at      DATETIME2     NOT NULL,
    CONSTRAINT fk_notice_log_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
  CREATE INDEX ix_notice_log_tenant_created ON client_notice_log(tenant_id, created_at DESC);
  CREATE INDEX ix_notice_log_created ON client_notice_log(created_at);
END;
