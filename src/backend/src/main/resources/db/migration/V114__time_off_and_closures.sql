-- ── V114: ausencias de profesionales y cierres del salón (RSV-01, A1) ─────────────────────────
-- Both tables hold half-open intervals [start_at, end_at) as instants (the salon's local days are
-- converted when saved). all_day only says how to show them. reason: VACATION | LEAVE | TRAINING | OTHER.
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'professional_time_off') AND type = N'U')
BEGIN
  CREATE TABLE professional_time_off (
    id              BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id       BIGINT        NOT NULL,
    professional_id BIGINT        NOT NULL,
    start_at        DATETIME2     NOT NULL,
    end_at          DATETIME2     NOT NULL,
    all_day         BIT           NOT NULL CONSTRAINT df_professional_time_off_all_day DEFAULT 0,
    reason          VARCHAR(16)   NOT NULL,
    note            NVARCHAR(300) NULL,
    created_at      DATETIME2     NOT NULL,
    CONSTRAINT fk_professional_time_off_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
    CONSTRAINT fk_professional_time_off_professional FOREIGN KEY (professional_id) REFERENCES professionals(id)
  );
  EXEC('CREATE INDEX ix_professional_time_off_tenant_range ON professional_time_off(tenant_id, start_at, end_at)');
  EXEC('CREATE INDEX ix_professional_time_off_professional ON professional_time_off(professional_id, start_at)');
END;

IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'salon_closures') AND type = N'U')
BEGIN
  CREATE TABLE salon_closures (
    id         BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id  BIGINT        NOT NULL,
    start_at   DATETIME2     NOT NULL,
    end_at     DATETIME2     NOT NULL,
    all_day    BIT           NOT NULL CONSTRAINT df_salon_closures_all_day DEFAULT 0,
    reason     VARCHAR(16)   NOT NULL,
    note       NVARCHAR(300) NULL,
    created_at DATETIME2     NOT NULL,
    CONSTRAINT fk_salon_closures_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
  EXEC('CREATE INDEX ix_salon_closures_tenant_range ON salon_closures(tenant_id, start_at, end_at)');
END;
