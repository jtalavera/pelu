-- ── V127: feature flag de la ficha técnica y fórmulas (Épica B, B0) ────────────────────────────
-- Arranca APAGADO globalmente. Valor efectivo = global AND tier AND tenant (FeatureFlagService):
-- una administradora de plataforma lo habilita por tier o por salón.
IF NOT EXISTS (SELECT 1 FROM feature_flags WHERE flag_key = 'TECHNICAL_RECORD')
  INSERT INTO feature_flags (flag_key, enabled, description)
  VALUES ('TECHNICAL_RECORD', 0, 'Technical record of each visit (templates, color formula, history and patch tests) inside the service record.');
