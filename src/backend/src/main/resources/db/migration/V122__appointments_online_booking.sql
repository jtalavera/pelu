-- ── V122: datos del turno de la reserva online (RSV-05, A4a) ────────────────────────────────────
-- source: STAFF (agenda del salón) | ONLINE (página pública) | ASSISTANT (asistente); los existentes quedan STAFF.
-- contact_*: el contacto VERIFICADO de la reserva online. Los mensajes de ese turno van a este contacto aunque la
-- clienta vinculada tenga otro celular en su ficha. manage_token_version invalida los enlaces de gestión (A5).
-- booking_note: nota opcional de la clienta (máx. 200); nunca viaja en mensajes.
IF COL_LENGTH('appointments', 'source') IS NULL
  ALTER TABLE appointments ADD source VARCHAR(16) NOT NULL CONSTRAINT df_appointments_source DEFAULT 'STAFF';
IF COL_LENGTH('appointments', 'contact_phone') IS NULL
  ALTER TABLE appointments ADD contact_phone VARCHAR(32) NULL;
IF COL_LENGTH('appointments', 'contact_email') IS NULL
  ALTER TABLE appointments ADD contact_email NVARCHAR(200) NULL;
IF COL_LENGTH('appointments', 'contact_whatsapp_opt_in') IS NULL
  ALTER TABLE appointments ADD contact_whatsapp_opt_in BIT NOT NULL CONSTRAINT df_appointments_contact_wa_opt_in DEFAULT 0;
IF COL_LENGTH('appointments', 'manage_token_version') IS NULL
  ALTER TABLE appointments ADD manage_token_version INT NOT NULL CONSTRAINT df_appointments_manage_token_version DEFAULT 0;
IF COL_LENGTH('appointments', 'booking_note') IS NULL
  ALTER TABLE appointments ADD booking_note NVARCHAR(200) NULL;
