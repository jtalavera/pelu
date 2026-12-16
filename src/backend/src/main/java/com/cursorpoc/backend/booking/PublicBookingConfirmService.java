package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.BookingOtpService.Channel;
import com.cursorpoc.backend.booking.OnlineBookingBooker.Person;
import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.service.AuditLogService;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-05: validates what a stranger sends, checks the code and hands over to {@link
 * OnlineBookingBooker}. Deliberately NOT transactional: the count of wrong tries has to survive a
 * wrong code, and the booking has its own transaction. The server trusts nothing from the client
 * (criterio 7): the slot, the service, the professional and the rules are all decided again there.
 */
@Service
public class PublicBookingConfirmService {

  private static final Logger log = LoggerFactory.getLogger(PublicBookingConfirmService.class);
  private static final int NOTE_MAX = 200;
  private static final int NAME_MAX = 120;

  private final BookingOtpService otpService;
  private final OnlineBookingBooker booker;
  private final AuditLogService audit;

  public PublicBookingConfirmService(
      BookingOtpService otpService, OnlineBookingBooker booker, AuditLogService audit) {
    this.otpService = otpService;
    this.booker = booker;
    this.audit = audit;
  }

  public PublicBookingDtos.OtpSent requestCode(
      OpenSalon salon, PublicBookingRequests.Otp r, String clientIp) {
    Channel channel = parseChannel(r.channel());
    BookingOtpService.Sent sent =
        otpService.request(salon, r.phone(), r.email(), channel, clientIp);
    return new PublicBookingDtos.OtpSent(
        true, sent.channel().name(), sent.expiresInSeconds(), sent.resendAfterSeconds());
  }

  public PublicBookingDtos.Booked confirm(OpenSalon salon, PublicBookingRequests.Confirm r) {
    if (r.serviceId() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_SERVICE_NOT_FOUND");
    }
    Instant startAt = parseStart(r.startAt());
    String name = r.fullName() == null ? "" : r.fullName().trim().replaceAll("\\s+", " ");
    if (name.length() < 2 || name.length() > NAME_MAX) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_NAME");
    }
    String phone = BookingOtpService.requirePhone(r.phone());
    String email = BookingOtpService.optionalEmail(r.email());
    String note = r.note() == null || r.note().isBlank() ? null : r.note().trim();
    if (note != null && note.length() > NOTE_MAX) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "NOTE_TOO_LONG");
    }
    if (!Boolean.TRUE.equals(r.termsAccepted())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TERMS_REQUIRED");
    }

    // The code first: a wrong one counts an attempt and stops here.
    BookingOtpService.Verified verified =
        otpService.check(salon.tenantId(), phone, email, r.code());
    OnlineBookingBooker.Result result =
        booker.book(
            salon,
            verified,
            new Person(
                name,
                phone,
                email,
                note,
                Boolean.TRUE.equals(r.whatsappOptIn()),
                BookingOrigin.parse(r.origin()).orElse(null)),
            r.serviceId(),
            r.professionalId(),
            startAt);
    audit.recordExternalAction(
        salon.tenantId(),
        "online-booking",
        "appointments",
        "create",
        String.valueOf(result.appointmentId()),
        "ONLINE_BOOKING");
    log.info(
        "BOOKING online confirmed tenantId={} appointmentId={}",
        salon.tenantId(),
        result.appointmentId());
    return result.booked();
  }

  private static Channel parseChannel(String raw) {
    if (raw == null || raw.isBlank() || "WHATSAPP".equalsIgnoreCase(raw.trim())) {
      return Channel.WHATSAPP;
    }
    if ("EMAIL".equalsIgnoreCase(raw.trim())) {
      return Channel.EMAIL;
    }
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_CHANNEL");
  }

  private static Instant parseStart(String raw) {
    try {
      return Instant.parse(raw == null ? "" : raw.trim());
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_START");
    }
  }
}
