package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.service.SifenQrImageService;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-10: what the administrator needs to spread the booking address — the link (with the origin
 * variants {@code ?c=instagram|…}), a suggested text for the Instagram bio and for WhatsApp, the QR
 * code and how many online bookings each origin brought in the last 30 days. Needs the salon's
 * address (slug): without it {@code 409 BOOKING_NOT_READY}.
 */
@Service
public class BookingShareService {

  public static final int STATS_DAYS = 30;
  private static final int QR_PIXELS = 720;

  /** One link per origin, ready to paste where it belongs. */
  public record OriginLink(String origin, String url) {}

  /** Bookings brought by an origin ({@code DIRECT} = the plain address, no {@code ?c=}). */
  public record OriginCount(String origin, long count) {}

  public record Share(
      String salonName,
      String url,
      String instagramText,
      String whatsappText,
      List<OriginLink> links,
      List<OriginCount> counts,
      int days) {}

  private final BookingSettingsRepository settingsRepository;
  private final BusinessProfileRepository businessProfiles;
  private final AppointmentRepository appointments;
  private final BookingConfig config;
  private final SifenQrImageService qr;

  public BookingShareService(
      BookingSettingsRepository settingsRepository,
      BusinessProfileRepository businessProfiles,
      AppointmentRepository appointments,
      BookingConfig config,
      SifenQrImageService qr) {
    this.settingsRepository = settingsRepository;
    this.businessProfiles = businessProfiles;
    this.appointments = appointments;
    this.config = config;
    this.qr = qr;
  }

  @Transactional(readOnly = true)
  public Share share(long tenantId) {
    String url = baseUrl(tenantId);
    String name = salonName(tenantId);
    List<OriginLink> links = new ArrayList<>();
    for (BookingOrigin o : BookingOrigin.values()) {
      links.add(new OriginLink(o.key(), withOrigin(url, o)));
    }
    return new Share(
        name,
        url,
        "Reservá tu turno en "
            + name
            + " en un minuto, sin llamadas 👇\n"
            + withOrigin(url, BookingOrigin.INSTAGRAM),
        "Hola! Podés reservar tu turno en "
            + name
            + " desde acá: "
            + withOrigin(url, BookingOrigin.WHATSAPP),
        links,
        counts(tenantId),
        STATS_DAYS);
  }

  /**
   * The QR as a PNG. {@code origin} is a {@code ?c=} key; unknown or missing = the plain address.
   */
  @Transactional(readOnly = true)
  public byte[] qrPng(long tenantId, String origin) {
    String url = baseUrl(tenantId);
    BookingOrigin o = BookingOrigin.parse(origin).orElse(null);
    return qr.renderPng(o == null ? url : withOrigin(url, o), QR_PIXELS);
  }

  private List<OriginCount> counts(long tenantId) {
    Instant since = Instant.now().minus(Duration.ofDays(STATS_DAYS));
    Map<String, Long> byKey = new HashMap<>();
    for (Object[] row :
        appointments.countOnlineByOrigin(tenantId, AppointmentSource.ONLINE, since)) {
      String key = row[0] == null ? "direct" : String.valueOf(row[0]);
      byKey.merge(key, ((Number) row[1]).longValue(), Long::sum);
    }
    List<OriginCount> out = new ArrayList<>();
    for (BookingOrigin o : BookingOrigin.values()) {
      out.add(new OriginCount(o.key(), byKey.getOrDefault(o.key(), 0L)));
    }
    out.add(new OriginCount("direct", byKey.getOrDefault("direct", 0L)));
    return out;
  }

  private String baseUrl(long tenantId) {
    String slug = settingsRepository.findByTenantId(tenantId).map(s -> s.getSlug()).orElse(null);
    if (slug == null || slug.isBlank()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_NOT_READY");
    }
    return config.publicUrl(slug);
  }

  private String salonName(long tenantId) {
    return businessProfiles
        .findByTenantId(tenantId)
        .map(b -> b.getBusinessName())
        .filter(n -> n != null && !n.isBlank())
        .map(String::trim)
        .orElse("nuestro salón");
  }

  private static String withOrigin(String url, BookingOrigin o) {
    return url + "?c=" + o.key();
  }
}
