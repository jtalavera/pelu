package com.cursorpoc.backend.booking;

/**
 * Bodies of the public booking POSTs. {@code website} is the honeypot: real people leave it empty.
 */
public final class PublicBookingRequests {

  private PublicBookingRequests() {}

  /**
   * Asks for a verification code. {@code channel} is {@code WHATSAPP} (default) or {@code EMAIL}.
   */
  public record Otp(String phone, String email, String channel, String website) {}

  /** Confirms the booking with the code. {@code professionalId} null means «Cualquiera». */
  public record Confirm(
      Long serviceId,
      Long professionalId,
      String startAt,
      String fullName,
      String phone,
      String email,
      String note,
      Boolean whatsappOptIn,
      Boolean termsAccepted,
      String code,
      String website) {}
}
