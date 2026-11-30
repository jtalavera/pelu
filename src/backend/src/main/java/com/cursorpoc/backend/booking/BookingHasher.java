package com.cursorpoc.backend.booking;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * Keyed hash (HMAC-SHA256) of the values the public booking must not keep in clear: IP addresses,
 * phones, emails and verification codes (RT-07). Without the server secret (a salon cannot be open
 * then) a fixed key is used so the callers never answer differently and reveal the configuration
 * (RT-01).
 */
@Component
public class BookingHasher {

  private static final String FALLBACK_KEY = "femme-booking-hash";

  private final BookingConfig config;

  public BookingHasher(BookingConfig config) {
    this.config = config;
  }

  /**
   * Hex HMAC of {@code value}, scoped by {@code purpose} so equal values never collide across uses.
   */
  public String hash(String purpose, String value) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      String key = config.isConfigured() ? config.tokenSecret() : FALLBACK_KEY;
      mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return HexFormat.of()
          .formatHex(mac.doFinal((purpose + ":" + value).getBytes(StandardCharsets.UTF_8)));
    } catch (Exception e) {
      throw new IllegalStateException("Cannot hash booking value", e);
    }
  }

  /** Constant-time comparison of two hex hashes. */
  public static boolean same(String a, String b) {
    return MessageDigest.isEqual(
        a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
  }
}
