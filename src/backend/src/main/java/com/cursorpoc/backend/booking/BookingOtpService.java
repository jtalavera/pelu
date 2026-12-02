package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.BookingOtp;
import com.cursorpoc.backend.domain.WhatsAppPlatformConfig;
import com.cursorpoc.backend.repository.BookingOtpRepository;
import com.cursorpoc.backend.service.EmailService;
import com.cursorpoc.backend.util.PhoneNumberNormalizer;
import com.cursorpoc.backend.whatsapp.PlatformAlertService;
import com.cursorpoc.backend.whatsapp.WhatsAppPlatformConfigService;
import com.cursorpoc.backend.whatsapp.WhatsAppSender;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-05: the verification code of the public booking. A 6-digit code goes to the phone over
 * WhatsApp (default) or to an email; it expires in 10 minutes, allows 5 wrong tries, can be resent
 * after 60 s and at most 3 times an hour per phone (and per email). Only keyed hashes are stored;
 * neither the code nor the phone or email is ever logged (RT-07). Answers never say whether a
 * phone, email or name already existed (criterio 13).
 */
@Service
public class BookingOtpService {

  private static final Logger log = LoggerFactory.getLogger(BookingOtpService.class);
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}$");

  public enum Channel {
    WHATSAPP,
    EMAIL
  }

  /** What the page needs after asking for a code. */
  public record Sent(Channel channel, int expiresInSeconds, int resendAfterSeconds) {}

  /** A correct code: which row, and how the contact was verified. */
  public record Verified(long otpId, Channel channel, String phone, String email) {}

  private final BookingOtpRepository otps;
  private final BookingHasher hasher;
  private final WhatsAppSender whatsApp;
  private final EmailService email;
  private final ObjectProvider<BookingOtpTap> tap;
  private final PublicBookingRateLimiter limiter;
  private final int ttlMinutes;
  private final int maxAttempts;
  private final int resendSeconds;
  private final int perPhonePerHour;
  private final WhatsAppPlatformConfigService platformConfig;
  private final PlatformAlertService alerts;
  private final int perEmailPerHour;
  private final int perIpPerHour;
  private final int perSalonPerDay;

  public BookingOtpService(
      BookingOtpRepository otps,
      BookingHasher hasher,
      WhatsAppSender whatsApp,
      EmailService email,
      ObjectProvider<BookingOtpTap> tap,
      PublicBookingRateLimiter limiter,
      WhatsAppPlatformConfigService platformConfig,
      PlatformAlertService alerts,
      @Value("${app.femme.booking.otp.ttl-minutes:10}") int ttlMinutes,
      @Value("${app.femme.booking.otp.max-attempts:5}") int maxAttempts,
      @Value("${app.femme.booking.otp.resend-seconds:60}") int resendSeconds,
      @Value("${app.femme.booking.otp.per-phone-per-hour:3}") int perPhonePerHour,
      @Value("${app.femme.booking.otp.per-email-per-hour:3}") int perEmailPerHour,
      @Value("${app.femme.booking.otp.per-ip-per-hour:10}") int perIpPerHour,
      @Value("${app.femme.booking.otp.per-salon-per-day:300}") int perSalonPerDay) {
    this.otps = otps;
    this.hasher = hasher;
    this.whatsApp = whatsApp;
    this.email = email;
    this.tap = tap;
    this.limiter = limiter;
    this.platformConfig = platformConfig;
    this.alerts = alerts;
    this.ttlMinutes = ttlMinutes;
    this.maxAttempts = maxAttempts;
    this.resendSeconds = resendSeconds;
    this.perPhonePerHour = perPhonePerHour;
    this.perEmailPerHour = perEmailPerHour;
    this.perIpPerHour = perIpPerHour;
    this.perSalonPerDay = perSalonPerDay;
  }

  /**
   * HU-WAP-08 criterio 7: one IP (or one salon's page) asking codes for many DIFFERENT phones that
   * never finish a booking is somebody using the page to spend the platform's WhatsApp. The IP is
   * blocked from asking more codes for the next hour (the codes that count age out of the window),
   * and a salon's WhatsApp codes are offered by email instead; the platform is alerted either way.
   */
  private void checkAbuse(long tenantId, Channel channel, String ipHash, Instant hourAgo) {
    WhatsAppPlatformConfig cfg = platformConfig.get();
    if (ipHash != null
        && cfg.getAbusePhonesPerIpPerHour() > 0
        && otps.countOpenPhonesByIpSince(ipHash, hourAgo) >= cfg.getAbusePhonesPerIpPerHour()) {
      alerts.raise(
          "WHATSAPP_ABUSE_SUSPECTED",
          "ip:" + ipHash.substring(0, 12),
          "One address asked codes for " + cfg.getAbusePhonesPerIpPerHour() + "+ different phones");
      log.warn("BOOKING otp abuse: address blocked tenantId={}", tenantId);
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED");
    }
    if (channel == Channel.WHATSAPP
        && cfg.getAbusePhonesPerSalonPerHour() > 0
        && otps.countOpenPhonesByTenantSince(tenantId, hourAgo)
            >= cfg.getAbusePhonesPerSalonPerHour()) {
      alerts.raise(
          "WHATSAPP_ABUSE_SUSPECTED",
          "salon:" + tenantId,
          "The booking page asked codes for "
              + cfg.getAbusePhonesPerSalonPerHour()
              + "+ different phones in an hour");
      log.warn("BOOKING otp abuse: WhatsApp blocked for the salon tenantId={}", tenantId);
      throw new ResponseStatusException(HttpStatus.CONFLICT, "OTP_CHANNEL_UNAVAILABLE");
    }
  }

  /** The phone in E.164, or {@code 400 INVALID_PHONE}. */
  public static String requirePhone(String raw) {
    return PhoneNumberNormalizer.normalize(raw)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_PHONE"));
  }

  /** The email trimmed and lower-cased, {@code null} when blank, or {@code 400 INVALID_EMAIL}. */
  public static String optionalEmail(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String e = raw.trim().toLowerCase(java.util.Locale.ROOT);
    if (e.length() > 200 || !EMAIL.matcher(e).matches()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL");
    }
    return e;
  }

  /**
   * Creates and sends a code. Not transactional on purpose: the row is saved first (so it counts),
   * the send is awaited, and the row is removed again if the channel could not deliver.
   */
  public Sent request(
      OpenSalon salon, String rawPhone, String rawEmail, Channel channel, String clientIp) {
    String phone = requirePhone(rawPhone);
    String mail = optionalEmail(rawEmail);
    if (channel == Channel.EMAIL && mail == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_EMAIL");
    }
    long tenantId = salon.tenantId();
    Instant now = Instant.now();
    String phoneHash = hasher.hash("phone", phone);
    String emailHash = mail == null ? null : hasher.hash("email", mail);

    // Limits (D4): the newest code of the phone gives the resend wait; the rest are counted.
    List<BookingOtp> latest = otps.findOpenByPhone(tenantId, phoneHash, PageRequest.of(0, 1));
    if (!latest.isEmpty() && latest.get(0).getCreatedAt().plusSeconds(resendSeconds).isAfter(now)) {
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED");
    }
    Instant hourAgo = now.minus(Duration.ofHours(1));
    if (otps.countByPhoneSince(tenantId, phoneHash, hourAgo) >= perPhonePerHour
        || (emailHash != null
            && otps.countByEmailSince(tenantId, emailHash, hourAgo) >= perEmailPerHour)
        || otps.countByTenantSince(tenantId, now.minus(Duration.ofDays(1))) >= perSalonPerDay) {
      log.warn("BOOKING otp limit reached tenantId={}", tenantId);
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED");
    }
    limiter.check("OTP_IP", clientIp, perIpPerHour, Duration.ofHours(1));
    String ipHash = clientIp == null || clientIp.isBlank() ? null : hasher.hash("ip", clientIp);
    checkAbuse(tenantId, channel, ipHash, hourAgo);

    String code = String.format("%06d", RANDOM.nextInt(1_000_000));
    BookingOtp created =
        new BookingOtp(
            tenantId,
            channel.name(),
            phoneHash,
            channel == Channel.EMAIL ? emailHash : null,
            hasher.hash("code:" + phoneHash, code),
            now,
            now.plus(Duration.ofMinutes(ttlMinutes)));
    created.setIpHash(ipHash);
    BookingOtp row = otps.save(created);
    try {
      deliver(salon, channel, phone, mail, code);
    } catch (RuntimeException e) {
      otps.delete(row);
      log.info("BOOKING otp channel unavailable tenantId={} channel={}", tenantId, channel);
      throw new ResponseStatusException(HttpStatus.CONFLICT, "OTP_CHANNEL_UNAVAILABLE");
    }
    tap.ifAvailable(t -> t.record(tenantId, phone, mail, channel.name(), code));
    log.info("BOOKING otp sent tenantId={} channel={}", tenantId, channel);
    return new Sent(channel, ttlMinutes * 60, resendSeconds);
  }

  private void deliver(OpenSalon salon, Channel channel, String phone, String mail, String code) {
    if (channel == Channel.WHATSAPP) {
      whatsApp.sendVerificationCode(salon.tenantId(), phone, code);
      return;
    }
    email.sendPlainTextEmail(
        mail,
        "Tu código de verificación",
        "Tu código para reservar en "
            + salon.businessName()
            + " es "
            + code
            + ". Vence en "
            + ttlMinutes
            + " minutos. Si no lo pediste, ignorá este mensaje.");
  }

  /**
   * Checks a code. A wrong code counts an attempt, and that count must survive the error, so this
   * runs in its own transaction that does not roll back on the answer.
   */
  @Transactional(noRollbackFor = ResponseStatusException.class)
  public Verified check(long tenantId, String rawPhone, String rawEmail, String code) {
    String phone = requirePhone(rawPhone);
    String mail = optionalEmail(rawEmail);
    String phoneHash = hasher.hash("phone", phone);
    List<BookingOtp> open = otps.findOpenByPhone(tenantId, phoneHash, PageRequest.of(0, 1));
    if (open.isEmpty() || code == null || !code.matches("\\d{6}")) {
      throw otpError("OTP_INVALID");
    }
    BookingOtp otp = open.get(0);
    Channel channel = Channel.valueOf(otp.getChannel());
    if (channel == Channel.EMAIL
        && (mail == null || !BookingHasher.same(otp.getEmailHash(), hasher.hash("email", mail)))) {
      throw otpError("OTP_INVALID");
    }
    if (otp.getExpiresAt().isBefore(Instant.now())) {
      throw otpError("OTP_EXPIRED");
    }
    if (otp.getAttempts() >= maxAttempts) {
      throw otpError("OTP_ATTEMPTS_EXCEEDED");
    }
    if (!BookingHasher.same(otp.getCodeHash(), hasher.hash("code:" + phoneHash, code))) {
      otp.registerFailedAttempt();
      otps.save(otp);
      throw otpError("OTP_INVALID");
    }
    return new Verified(otp.getId(), channel, phone, mail);
  }

  /** Marks the code used, inside the booking transaction; {@code OTP_INVALID} if it already was. */
  @Transactional
  public void consume(long otpId) {
    if (otps.consume(otpId, Instant.now()) == 0) {
      throw otpError("OTP_INVALID");
    }
  }

  @Scheduled(fixedDelay = 3_600_000L, initialDelay = 3_600_000L)
  @Transactional
  public void purge() {
    otps.deleteOlderThan(Instant.now().minus(Duration.ofDays(2)));
  }

  private static ResponseStatusException otpError(String code) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
  }
}
