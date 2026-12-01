package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * RSV-06 (criterio 1): the signed link that lets the person who booked see, cancel or move her
 * turno: {@code /r/<slug>/turno/<token>}. The token is NOT stored: it is regenerated from the
 * server secret on the tenant, the turno and the turno's {@code manage_token_version}
 * (HMAC-SHA256), so it can go in every message. Raising the version kills every link already sent
 * (cancel, reschedule, completion, no-show). The token carries the turno's id in front of the MAC,
 * which is useless without a valid MAC.
 */
@Component
public class ManageLinks {

  private static final int MAC_LENGTH = 32;
  private static final String PURPOSE = "manage";

  private final BookingConfig config;
  private final BookingHasher hasher;
  private final BookingSettingsRepository settings;
  private final AppointmentRepository appointments;

  public ManageLinks(
      BookingConfig config,
      BookingHasher hasher,
      BookingSettingsRepository settings,
      AppointmentRepository appointments) {
    this.config = config;
    this.hasher = hasher;
    this.settings = settings;
    this.appointments = appointments;
  }

  /** Links need the server secret; without it nothing can be signed (BOOKING_NOT_CONFIGURED). */
  public boolean isAvailable() {
    return config.isConfigured();
  }

  /** The token of a turno at its current version. */
  public String token(Appointment a) {
    return Long.toString(a.getId(), 36)
        + "."
        + mac(a.getTenant().getId(), a.getId(), a.getManageTokenVersion());
  }

  /** The variable part of the template's link button: {@code <slug>/turno/<token>}. */
  public Optional<String> linkSuffix(long tenantId, long appointmentId) {
    if (!isAvailable()) {
      return Optional.empty();
    }
    return appointments
        .findByIdAndTenant_Id(appointmentId, tenantId)
        .flatMap(a -> slug(tenantId).map(s -> s + "/turno/" + token(a)));
  }

  /** The full address to copy, e.g. {@code https://app.example.com/r/bella/turno/<token>}. */
  public Optional<String> url(Appointment a) {
    if (!isAvailable()) {
      return Optional.empty();
    }
    return slug(a.getTenant().getId()).map(s -> config.publicUrl(s) + "/turno/" + token(a));
  }

  /**
   * The turno a token opens, or empty for ANY problem (malformed, wrong MAC, old version, another
   * tenant's turno): the caller answers the same 404 for all of them (criterio 8).
   */
  public Optional<Appointment> verify(long tenantId, String token) {
    if (!isAvailable() || token == null) {
      return Optional.empty();
    }
    int dot = token.indexOf('.');
    if (dot <= 0 || dot == token.length() - 1 || token.length() > 80) {
      return Optional.empty();
    }
    long id;
    try {
      id = Long.parseLong(token.substring(0, dot), 36);
    } catch (NumberFormatException e) {
      return Optional.empty();
    }
    String given = token.substring(dot + 1);
    return appointments
        .findByIdAndTenant_Id(id, tenantId)
        .filter(
            a -> BookingHasher.same(mac(tenantId, a.getId(), a.getManageTokenVersion()), given));
  }

  private Optional<String> slug(long tenantId) {
    return settings
        .findByTenantId(tenantId)
        .map(s -> s.getSlug())
        .filter(s -> s != null && !s.isBlank());
  }

  private String mac(long tenantId, long appointmentId, int version) {
    return hasher
        .hash(PURPOSE, tenantId + ":" + appointmentId + ":" + version)
        .substring(0, MAC_LENGTH);
  }
}
