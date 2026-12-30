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

  /**
   * Confirms the booking with the code. {@code professionalId} null means «Cualquiera». {@code
   * origin} is the optional {@code ?c=} of the link (RSV-10); an unknown one is ignored. {@code
   * document} is the person's CI or RUC (HU-144, required): with the phone it decides whether she
   * is the client already on file.
   */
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
      String website,
      String origin,
      String document) {

    /** A confirmation without an origin link (the shape every caller used before RSV-10). */
    public Confirm(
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
        String website) {
      this(
          serviceId,
          professionalId,
          startAt,
          fullName,
          phone,
          email,
          note,
          whatsappOptIn,
          termsAccepted,
          code,
          website,
          null,
          null);
    }
  }
}
