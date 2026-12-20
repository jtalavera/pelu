-- ── V136: posibles duplicados de clientes y fusión (HU-112) ─────────────────────────────────────
-- clients.merged_into_client_id / merged_at: una ficha fusionada NO se borra: queda archivada (active = 0) y apunta a la
--   ficha que se conservó, para la auditoría y para encontrar su rastro.
-- client_duplicate_dismissals: pares de fichas que el salón marcó «No es la misma persona»; no se vuelven a sugerir.
--   El par se guarda ordenado (client_low_id < client_high_id). Sin claves foráneas: un par descartado no debe frenar
--   ninguna operación sobre las fichas.

IF COL_LENGTH('clients', 'merged_into_client_id') IS NULL
  ALTER TABLE clients ADD merged_into_client_id BIGINT NULL;

IF COL_LENGTH('clients', 'merged_at') IS NULL
  ALTER TABLE clients ADD merged_at DATETIME2 NULL;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'client_duplicate_dismissals') AND type = N'U')
BEGIN
  CREATE TABLE client_duplicate_dismissals (
    id                  BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id           BIGINT        NOT NULL,
    client_low_id       BIGINT        NOT NULL,
    client_high_id      BIGINT        NOT NULL,
    dismissed_at        DATETIME2     NOT NULL,
    dismissed_by_email  NVARCHAR(320) NULL,
    CONSTRAINT fk_client_dup_dismiss_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
    CONSTRAINT uq_client_dup_dismiss UNIQUE (tenant_id, client_low_id, client_high_id)
  );
END;
