-- A tip loaded by hand now records how it was paid and the open cash session it entered, so the
-- register's expected cash and per-method breakdown include it (same as post-issue tips, HU-73).
-- Rows created before this migration keep NULLs: they never touched a register.
ALTER TABLE manual_tips ADD payment_method VARCHAR(20) NULL;
ALTER TABLE manual_tips ADD card_brand VARCHAR(20) NULL;
ALTER TABLE manual_tips ADD card_brand_other_description VARCHAR(100) NULL;
ALTER TABLE manual_tips ADD cash_session_id BIGINT NULL;
ALTER TABLE manual_tips ADD CONSTRAINT fk_manual_tips_cash_session
  FOREIGN KEY (cash_session_id) REFERENCES cash_sessions (id);
CREATE INDEX ix_manual_tips_cash_session ON manual_tips (cash_session_id);
