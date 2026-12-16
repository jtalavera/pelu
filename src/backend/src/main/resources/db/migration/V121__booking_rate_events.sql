-- ── V121: límite de tasa de la reserva online pública (RSV-03/04, A3a) ─────────────────────────
-- One row per public request counted against a limit. key_hash is a keyed hash of the caller's IP
-- (scope IP) or of the salon id (scope SALON): the address itself is never stored. Rows older than
-- the longest window are purged by a scheduled job. A4 reuses the table for the verification codes.
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'booking_rate_events') AND type = N'U')
BEGIN
  CREATE TABLE booking_rate_events (
    id         BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    scope      VARCHAR(16) NOT NULL,
    key_hash   VARCHAR(64) NOT NULL,
    created_at DATETIME2   NOT NULL
  );
  EXEC('CREATE INDEX ix_booking_rate_events_key ON booking_rate_events(scope, key_hash, created_at)');
  EXEC('CREATE INDEX ix_booking_rate_events_created ON booking_rate_events(created_at)');
END;
