package com.cursorpoc.backend.booking;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * RT-03: the whitelist of what the public booking page may receive. No ids of clients, no prices or
 * commissions, no contact data of professionals. A field that is not needed is simply absent.
 */
public final class PublicBookingDtos {

  private PublicBookingDtos() {}

  public record ProfessionalItem(long id, String name) {}

  public record ServiceItem(long id, String name, List<ProfessionalItem> professionals) {}

  public record CategoryItem(String name, List<ServiceItem> services) {}

  /**
   * {@code address}/{@code phone} are absent unless the salon chose to show them. {@code today} is
   * the salon's local date (RT-06), so the page never depends on the visitor's clock or time zone.
   */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Catalog(
      boolean available,
      String businessName,
      String welcomeMessage,
      String address,
      String phone,
      Boolean anyProfessionalAllowed,
      Integer horizonDays,
      String today,
      Boolean whatsappNotices,
      String cancelPolicyText,
      List<CategoryItem> categories) {}

  /** A free start time; {@code startAt} is an ISO instant, {@code time} the salon's local HH:mm. */
  public record SlotItem(
      String date, String time, String startAt, long professionalId, String professionalName) {}

  public record DayItem(String date, int freeSlots) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Days(boolean available, List<DayItem> days, SlotItem earliest) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record DaySlots(
      boolean available, String date, List<SlotItem> slots, SlotItem nextWithSlots) {}

  /** The one answer for every salon that is not open (RT-01). */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Unavailable(boolean available) {
    public static Unavailable instance() {
      return new Unavailable(false);
    }
  }

  /** RSV-05: a code was sent. Never says whether the phone or email were known (criterio 13). */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record OtpSent(
      boolean available, String channel, Integer expiresInSeconds, Integer resendAfterSeconds) {}

  /**
   * RSV-05: the booking that was made. No internal ids (no way to enumerate turnos); {@code status}
   * is {@code CONFIRMED} or {@code PENDING} (waiting for the salon's approval). {@code address}
   * only when the salon shows it.
   */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Booked(
      boolean available,
      String status,
      String businessName,
      String serviceName,
      String professionalName,
      String date,
      String time,
      String startAt,
      String endAt,
      String address) {}
}
