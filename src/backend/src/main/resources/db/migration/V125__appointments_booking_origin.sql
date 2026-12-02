-- ── V125: origen de la reserva online (RSV-10, A6c) ────────────────────────────────────────────
-- booking_origin: de qué enlace vino la reserva (?c=instagram|facebook|tiktok|google|local|whatsapp); NULL = sin origen.
-- booked_at: cuándo se hizo la reserva online (la pantalla «Compartir» cuenta las de los últimos 30 días).
IF COL_LENGTH('appointments', 'booking_origin') IS NULL
  ALTER TABLE appointments ADD booking_origin VARCHAR(16) NULL;
IF COL_LENGTH('appointments', 'booked_at') IS NULL
  ALTER TABLE appointments ADD booked_at DATETIME2 NULL;
