-- ── V124: solicitudes de reserva online (RSV-07, A6a) ──────────────────────────────────────────
-- requested_at: cuándo quedó el turno esperando la aprobación del salón (la reserva o la reprogramación).
-- proposal_sent_at: el salón propuso otro horario; mientras exista, lo que la clienta elija desde su link
--   queda CONFIRMADO directo (sin segunda aprobación). Ambas se limpian al decidirse el turno.
IF COL_LENGTH('appointments', 'requested_at') IS NULL
  ALTER TABLE appointments ADD requested_at DATETIME2 NULL;
IF COL_LENGTH('appointments', 'proposal_sent_at') IS NULL
  ALTER TABLE appointments ADD proposal_sent_at DATETIME2 NULL;
