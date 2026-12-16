package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.WhatsAppPlatformConfig;
import com.cursorpoc.backend.repository.WhatsAppPlatformConfigRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-WAP-08 (criterios 2 y 3): the emergency switch and the limits of the shared number, kept in
 * the database so a platform administrator changes them at once, without a deploy. The environment
 * switch {@code app.femme.whatsapp.enabled} still exists; this one is the quick one.
 */
@Service
public class WhatsAppPlatformConfigService {

  private static final Logger log = LoggerFactory.getLogger(WhatsAppPlatformConfigService.class);
  static final int MAX_LIMIT = 1_000_000;

  /** The limits as the platform screen edits them. */
  public record Limits(
      int otpPerSalonPerDay,
      int otpGlobalPerDay,
      int messagesGlobalPerDay,
      int remindersAlertPerSalonDay,
      int abusePhonesPerIpPerHour,
      int abusePhonesPerSalonPerHour,
      int failureRateMinMessages,
      int failureRatePercent) {}

  private final WhatsAppPlatformConfigRepository repository;
  private final PlatformAlertService alerts;
  private final int initialOtpPerSalon;
  private final int initialOtpGlobal;
  private final int initialMessagesGlobal;
  private final int initialAbuseIp;
  private final int initialAbuseSalon;

  public WhatsAppPlatformConfigService(
      WhatsAppPlatformConfigRepository repository,
      PlatformAlertService alerts,
      @Value("${app.femme.whatsapp.limits.otp-per-salon-per-day:100}") int initialOtpPerSalon,
      @Value("${app.femme.whatsapp.limits.otp-global-per-day:1000}") int initialOtpGlobal,
      @Value("${app.femme.whatsapp.limits.messages-global-per-day:10000}")
          int initialMessagesGlobal,
      @Value("${app.femme.whatsapp.limits.abuse-phones-per-ip-per-hour:8}") int initialAbuseIp,
      @Value("${app.femme.whatsapp.limits.abuse-phones-per-salon-per-hour:30}")
          int initialAbuseSalon) {
    this.repository = repository;
    this.alerts = alerts;
    this.initialOtpPerSalon = initialOtpPerSalon;
    this.initialOtpGlobal = initialOtpGlobal;
    this.initialMessagesGlobal = initialMessagesGlobal;
    this.initialAbuseIp = initialAbuseIp;
    this.initialAbuseSalon = initialAbuseSalon;
  }

  /**
   * The single configuration row. Production creates it with the migration's defaults; a database
   * without that row (tests and e2e build the schema from the entities) gets one with the initial
   * values of the {@code app.femme.whatsapp.limits.*} properties, which those profiles raise so the
   * limits do not get in the way of unrelated specs.
   */
  @Transactional
  public WhatsAppPlatformConfig get() {
    return repository
        .findById(WhatsAppPlatformConfig.ID)
        .orElseGet(
            () -> {
              WhatsAppPlatformConfig c = new WhatsAppPlatformConfig();
              c.setOtpPerSalonPerDay(initialOtpPerSalon);
              c.setOtpGlobalPerDay(initialOtpGlobal);
              c.setMessagesGlobalPerDay(initialMessagesGlobal);
              c.setAbusePhonesPerIpPerHour(initialAbuseIp);
              c.setAbusePhonesPerSalonPerHour(initialAbuseSalon);
              return repository.save(c);
            });
  }

  @Transactional(readOnly = true)
  public boolean isEmergencyOff() {
    return repository
        .findById(WhatsAppPlatformConfig.ID)
        .map(c -> c.isEmergencyOff())
        .orElse(false);
  }

  @Transactional
  public WhatsAppPlatformConfig setEmergencyOff(boolean off) {
    WhatsAppPlatformConfig c = get();
    if (c.isEmergencyOff() != off) {
      c.setEmergencyOff(off);
      c.touch();
      log.warn("WHATSAPP emergency switch off={}", off);
      if (off) {
        alerts.raise(
            "WHATSAPP_EMERGENCY_OFF",
            "whatsapp",
            "The WhatsApp channel was switched off by a platform administrator");
      } else {
        alerts.resolveAll("WHATSAPP_EMERGENCY_OFF", "whatsapp");
      }
    }
    return c;
  }

  public static Limits limitsOf(WhatsAppPlatformConfig c) {
    return new Limits(
        c.getOtpPerSalonPerDay(),
        c.getOtpGlobalPerDay(),
        c.getMessagesGlobalPerDay(),
        c.getRemindersAlertPerSalonDay(),
        c.getAbusePhonesPerIpPerHour(),
        c.getAbusePhonesPerSalonPerHour(),
        c.getFailureRateMinMessages(),
        c.getFailureRatePercent());
  }

  /** Replaces the limits; every one must be between 0 and 1.000.000 (the percent up to 100). */
  @Transactional
  public WhatsAppPlatformConfig updateLimits(Limits l) {
    for (int v :
        new int[] {
          l.otpPerSalonPerDay(),
          l.otpGlobalPerDay(),
          l.messagesGlobalPerDay(),
          l.remindersAlertPerSalonDay(),
          l.abusePhonesPerIpPerHour(),
          l.abusePhonesPerSalonPerHour(),
          l.failureRateMinMessages(),
          l.failureRatePercent()
        }) {
      if (v < 0 || v > MAX_LIMIT) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_LIMIT");
      }
    }
    if (l.failureRatePercent() > 100) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_LIMIT");
    }
    WhatsAppPlatformConfig c = get();
    c.setOtpPerSalonPerDay(l.otpPerSalonPerDay());
    c.setOtpGlobalPerDay(l.otpGlobalPerDay());
    c.setMessagesGlobalPerDay(l.messagesGlobalPerDay());
    c.setRemindersAlertPerSalonDay(l.remindersAlertPerSalonDay());
    c.setAbusePhonesPerIpPerHour(l.abusePhonesPerIpPerHour());
    c.setAbusePhonesPerSalonPerHour(l.abusePhonesPerSalonPerHour());
    c.setFailureRateMinMessages(l.failureRateMinMessages());
    c.setFailureRatePercent(l.failureRatePercent());
    c.touch();
    log.info("WHATSAPP limits updated");
    return c;
  }
}
