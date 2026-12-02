package com.cursorpoc.backend.booking;

import java.util.Locale;
import java.util.Optional;

/**
 * RSV-10: where a booking link was shared. The public address accepts {@code ?c=<key>}; an unknown
 * value is simply ignored (criterio 4) and never breaks the booking. The key is stored on the turno
 * and, when the client is new, becomes her «¿Cómo nos conoció?» channel.
 */
public enum BookingOrigin {
  INSTAGRAM("INSTAGRAM", null),
  FACEBOOK("FACEBOOK", null),
  TIKTOK("TIKTOK", null),
  GOOGLE("GOOGLE", null),
  /** The poster or the sign at the salon. */
  LOCAL("PASO_POR_EL_LOCAL", null),
  /** The client acquisition enum has no WhatsApp: it is «Otro» with the detail «WhatsApp». */
  WHATSAPP("OTRO", "WhatsApp");

  private final String clientChannel;
  private final String clientChannelOther;

  BookingOrigin(String clientChannel, String clientChannelOther) {
    this.clientChannel = clientChannel;
    this.clientChannelOther = clientChannelOther;
  }

  /** The key used in the link: {@code instagram}, {@code local}… */
  public String key() {
    return name().toLowerCase(Locale.ROOT);
  }

  /** {@code ClientAcquisitionChannel} name for a client created from this origin. */
  public String clientChannel() {
    return clientChannel;
  }

  /** Free-text detail, only for {@code OTRO}. */
  public String clientChannelOther() {
    return clientChannelOther;
  }

  /** The origin of a raw {@code ?c=} value, or empty when it is missing or unknown. */
  public static Optional<BookingOrigin> parse(String raw) {
    if (raw == null) {
      return Optional.empty();
    }
    String key = raw.trim().toUpperCase(Locale.ROOT);
    for (BookingOrigin o : values()) {
      if (o.name().equals(key)) {
        return Optional.of(o);
      }
    }
    return Optional.empty();
  }
}
