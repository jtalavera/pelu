package com.cursorpoc.backend.booking;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * e2e only ({@code femme.data-init.enabled=true}): remembers the last verification code per phone
 * so Playwright can read it. MUST NOT exist in production (tested in {@code
 * WhatsAppProductionDefaultsTest}).
 */
@Component
@ConditionalOnProperty(name = "femme.data-init.enabled", havingValue = "true")
public class InMemoryBookingOtpTap implements BookingOtpTap {

  /** The last code «sent» to a phone. */
  public record Sent(String code, String channel, String email) {}

  private final Map<String, Sent> lastByPhone = new ConcurrentHashMap<>();

  @Override
  public void record(long tenantId, String phoneE164, String email, String channel, String code) {
    lastByPhone.put(tenantId + ":" + phoneE164, new Sent(code, channel, email));
  }

  public Optional<Sent> last(long tenantId, String phoneE164) {
    return Optional.ofNullable(lastByPhone.get(tenantId + ":" + phoneE164));
  }
}
