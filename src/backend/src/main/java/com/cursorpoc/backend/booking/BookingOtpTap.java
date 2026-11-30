package com.cursorpoc.backend.booking;

/**
 * e2e only: lets the test support controller read the code that was «sent», since with WhatsApp and
 * email disabled it goes nowhere. The only implementation lives behind {@code
 * femme.data-init.enabled=true}; in production there is none and nothing but the hash is ever kept.
 */
public interface BookingOtpTap {

  void record(long tenantId, String phoneE164, String email, String channel, String code);
}
