package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.util.Optional;
import java.util.function.Function;
import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Component;

/**
 * The salon's own choice of the WhatsApp switches (RSV-02 criterio 11), read from {@code
 * booking_settings}. Order of precedence: a test override (e2e and tests only) → what the
 * administrator saved → the platform default of {@link PropertyBookingMessagingSettings} (OFF in
 * production). A salon that never touched the screen has {@code null}s and gets the default.
 */
@Primary
@Component
public class TenantBookingMessagingSettings implements BookingMessagingSettings {

  private final BookingSettingsRepository settings;
  private final PropertyBookingMessagingSettings defaults;

  public TenantBookingMessagingSettings(
      BookingSettingsRepository settings, PropertyBookingMessagingSettings defaults) {
    this.settings = settings;
    this.defaults = defaults;
  }

  private Optional<Boolean> saved(long tenantId, Function<BookingSettings, Boolean> column) {
    return settings.findByTenantId(tenantId).map(column);
  }

  @Override
  public boolean bookingNoticesEnabled(long tenantId) {
    return defaults
        .noticesOverride(tenantId)
        .or(() -> saved(tenantId, BookingSettings::getWaBookingConfirmations))
        .orElseGet(() -> defaults.bookingNoticesEnabled(tenantId));
  }

  @Override
  public boolean remindersEnabled(long tenantId) {
    return defaults
        .remindersOverride(tenantId)
        .or(() -> saved(tenantId, BookingSettings::getWaReminders))
        .orElseGet(() -> defaults.remindersEnabled(tenantId));
  }

  @Override
  public boolean buttonRepliesEnabled(long tenantId) {
    return defaults
        .buttonRepliesOverride(tenantId)
        .or(() -> saved(tenantId, BookingSettings::getWaReplyButtons))
        .orElseGet(() -> defaults.buttonRepliesEnabled(tenantId));
  }

  @Override
  public boolean showSalonPhone(long tenantId) {
    return saved(tenantId, BookingSettings::getWaShowSalonPhone)
        .orElseGet(() -> defaults.showSalonPhone(tenantId));
  }
}
