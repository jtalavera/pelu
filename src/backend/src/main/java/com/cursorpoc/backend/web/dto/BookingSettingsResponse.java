package com.cursorpoc.backend.web.dto;

import java.util.List;

/** The salon's online booking configuration, as the administrator's screen shows it (RSV-02). */
public record BookingSettingsResponse(
    String slug,
    /**
     * The public page, e.g. {@code https://app.example.com/r/bella}; null while there is no
     * address.
     */
    String publicUrl,
    boolean acceptingBookings,
    /** False when the server has no secret to sign links: bookings cannot be turned on. */
    boolean serverConfigured,
    Readiness readiness,
    String welcomeMessage,
    boolean showAddress,
    boolean showPhone,
    int minNoticeHours,
    int horizonDays,
    int stepMinutes,
    int maxFutureAppointments,
    boolean allowAnyProfessional,
    boolean requireApproval,
    int approvalExpiryHours,
    int cancelDeadlineHours,
    String cancelPolicyText,
    String notifyEmail,
    /** What the notices go to when {@code notifyEmail} is empty: the business' contact email. */
    String defaultNotifyEmail,
    Whatsapp whatsapp) {

  /** {@code missing}: {@code SLUG}, {@code SERVICE}, {@code PROFESSIONAL}, {@code SCHEDULE}. */
  public record Readiness(boolean ready, List<String> missing) {}

  /**
   * The «Mensajes a la clienta por WhatsApp» section. {@code available}: the salon has the
   * WHATSAPP_REMINDERS flag. {@code platformConfigured}: the platform has WhatsApp set up. The four
   * switches are the EFFECTIVE values (what is chosen, or the platform default when nothing is).
   */
  public record Whatsapp(
      boolean available,
      boolean platformConfigured,
      boolean bookingConfirmations,
      boolean reminders,
      boolean replyButtons,
      boolean showSalonPhone,
      boolean salonPhoneAvailable,
      long consentCount,
      long clientCount) {}
}
