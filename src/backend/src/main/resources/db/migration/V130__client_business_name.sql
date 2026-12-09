-- ── V130: razón social del cliente ──────────────────────────────────────────────────────────────
-- Un cliente con datos fiscales puede facturarse a nombre de una razón social distinta de su nombre
-- (p. ej. la empresa donde trabaja). Nullable: sin valor, el comprobante usa el nombre del cliente.
IF COL_LENGTH('clients', 'business_name') IS NULL
BEGIN
  ALTER TABLE clients ADD business_name NVARCHAR(255) NULL;
END;
