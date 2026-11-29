-- ── V115: online booking configuration (RSV-02, A2a) ──────────────────────────────────────────
-- booking_settings: the salon's rules. The WhatsApp switches are NULLABLE on purpose: NULL = «not
-- chosen yet», and then the platform default applies (OFF in production). Saving the screen writes
-- explicit values.
IF COL_LENGTH('booking_settings', 'welcome_message') IS NULL
  ALTER TABLE booking_settings ADD welcome_message NVARCHAR(300) NULL;
IF COL_LENGTH('booking_settings', 'show_address') IS NULL
  ALTER TABLE booking_settings ADD show_address BIT NOT NULL CONSTRAINT df_booking_settings_show_address DEFAULT 0;
IF COL_LENGTH('booking_settings', 'show_phone') IS NULL
  ALTER TABLE booking_settings ADD show_phone BIT NOT NULL CONSTRAINT df_booking_settings_show_phone DEFAULT 0;
IF COL_LENGTH('booking_settings', 'min_notice_hours') IS NULL
  ALTER TABLE booking_settings ADD min_notice_hours INT NOT NULL CONSTRAINT df_booking_settings_min_notice DEFAULT 2;
IF COL_LENGTH('booking_settings', 'horizon_days') IS NULL
  ALTER TABLE booking_settings ADD horizon_days INT NOT NULL CONSTRAINT df_booking_settings_horizon DEFAULT 30;
IF COL_LENGTH('booking_settings', 'step_minutes') IS NULL
  ALTER TABLE booking_settings ADD step_minutes INT NOT NULL CONSTRAINT df_booking_settings_step DEFAULT 30;
IF COL_LENGTH('booking_settings', 'max_future_appointments') IS NULL
  ALTER TABLE booking_settings ADD max_future_appointments INT NOT NULL CONSTRAINT df_booking_settings_max_future DEFAULT 3;
IF COL_LENGTH('booking_settings', 'allow_any_professional') IS NULL
  ALTER TABLE booking_settings ADD allow_any_professional BIT NOT NULL CONSTRAINT df_booking_settings_any_pro DEFAULT 0;
IF COL_LENGTH('booking_settings', 'require_approval') IS NULL
  ALTER TABLE booking_settings ADD require_approval BIT NOT NULL CONSTRAINT df_booking_settings_approval DEFAULT 1;
IF COL_LENGTH('booking_settings', 'approval_expiry_hours') IS NULL
  ALTER TABLE booking_settings ADD approval_expiry_hours INT NOT NULL CONSTRAINT df_booking_settings_expiry DEFAULT 4;
IF COL_LENGTH('booking_settings', 'cancel_deadline_hours') IS NULL
  ALTER TABLE booking_settings ADD cancel_deadline_hours INT NOT NULL CONSTRAINT df_booking_settings_cancel DEFAULT 12;
IF COL_LENGTH('booking_settings', 'cancel_policy_text') IS NULL
  ALTER TABLE booking_settings ADD cancel_policy_text NVARCHAR(500) NULL;
IF COL_LENGTH('booking_settings', 'notify_email') IS NULL
  ALTER TABLE booking_settings ADD notify_email VARCHAR(320) NULL;
IF COL_LENGTH('booking_settings', 'wa_booking_confirmations') IS NULL
  ALTER TABLE booking_settings ADD wa_booking_confirmations BIT NULL;
IF COL_LENGTH('booking_settings', 'wa_reminders') IS NULL
  ALTER TABLE booking_settings ADD wa_reminders BIT NULL;
IF COL_LENGTH('booking_settings', 'wa_reply_buttons') IS NULL
  ALTER TABLE booking_settings ADD wa_reply_buttons BIT NULL;
IF COL_LENGTH('booking_settings', 'wa_show_salon_phone') IS NULL
  ALTER TABLE booking_settings ADD wa_show_salon_phone BIT NULL;

-- What can be booked online. Off by default: nothing is offered until the administrator chooses.
IF COL_LENGTH('salon_services', 'bookable_online') IS NULL
  ALTER TABLE salon_services ADD bookable_online BIT NOT NULL CONSTRAINT df_salon_services_bookable DEFAULT 0;
IF COL_LENGTH('professionals', 'bookable_online') IS NULL
  ALTER TABLE professionals ADD bookable_online BIT NOT NULL CONSTRAINT df_professionals_bookable DEFAULT 0;

-- Which bookable services each professional does (the model had no such relation).
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'booking_professional_services') AND type = N'U')
BEGIN
  CREATE TABLE booking_professional_services (
    id              BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL,
    professional_id BIGINT NOT NULL,
    service_id      BIGINT NOT NULL,
    CONSTRAINT fk_bps_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
    CONSTRAINT fk_bps_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
    CONSTRAINT fk_bps_service FOREIGN KEY (service_id) REFERENCES salon_services(id),
    CONSTRAINT uq_bps_professional_service UNIQUE (professional_id, service_id)
  );
  EXEC('CREATE INDEX ix_bps_tenant ON booking_professional_services(tenant_id)');
END;
