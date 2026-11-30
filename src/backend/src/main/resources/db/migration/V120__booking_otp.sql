-- ── V120: códigos de verificación de la reserva online (RSV-05, A4a) ───────────────────────────
-- Un código por envío. Nunca se guarda el código ni el celular/email en claro: solo HMAC (clave del servidor).
-- channel: WHATSAPP | EMAIL. attempts cuenta los intentos fallidos (máx. 5). consumed_at se marca al crear el turno.
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'booking_otp') AND type = N'U')
BEGIN
  CREATE TABLE booking_otp (
    id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id   BIGINT      NOT NULL,
    channel     VARCHAR(16) NOT NULL,
    phone_hash  VARCHAR(64) NOT NULL,
    email_hash  VARCHAR(64) NULL,
    code_hash   VARCHAR(64) NOT NULL,
    attempts    INT         NOT NULL CONSTRAINT df_booking_otp_attempts DEFAULT 0,
    created_at  DATETIME2   NOT NULL,
    expires_at  DATETIME2   NOT NULL,
    consumed_at DATETIME2   NULL,
    CONSTRAINT fk_booking_otp_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
  EXEC('CREATE INDEX ix_booking_otp_lookup ON booking_otp(tenant_id, phone_hash, created_at)');
  EXEC('CREATE INDEX ix_booking_otp_created ON booking_otp(created_at)');
END;
