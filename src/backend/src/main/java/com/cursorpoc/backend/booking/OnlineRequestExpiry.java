package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * RSV-07: rejects the online requests nobody answered within the salon's {@code
 * approvalExpiryHours} (counted from the request, or from the proposal when one was sent). Each
 * request closes on its own transaction, so one failure never blocks the others.
 */
@Component
public class OnlineRequestExpiry {

  private static final Logger log = LoggerFactory.getLogger(OnlineRequestExpiry.class);

  private final AppointmentRepository appointments;
  private final BookingSettingsRepository settingsRepository;
  private final OnlineRequestService requests;

  public OnlineRequestExpiry(
      AppointmentRepository appointments,
      BookingSettingsRepository settingsRepository,
      OnlineRequestService requests) {
    this.appointments = appointments;
    this.settingsRepository = settingsRepository;
    this.requests = requests;
  }

  /** The job: rejects the requests nobody answered in time. Returns how many it closed. */
  public int expireDue(Instant now) {
    int closed = 0;
    for (Appointment a :
        appointments.findAllOnlineByStatus(
            AppointmentSource.ONLINE, AppointmentStatus.PENDING, now)) {
      long tenantId = a.getTenant().getId();
      Instant since = a.getProposalSentAt() != null ? a.getProposalSentAt() : a.getRequestedAt();
      if (since == null) {
        continue;
      }
      Optional<BookingSettings> s = settingsRepository.findByTenantId(tenantId);
      if (s.isEmpty()
          || !since.plus(Duration.ofHours(s.get().getApprovalExpiryHours())).isBefore(now)) {
        continue;
      }
      try {
        if (requests.expireOne(tenantId, a.getId())) {
          closed++;
        }
      } catch (RuntimeException e) {
        log.error(
            "BOOKING request expiry failed tenantId={} appointmentId={} error={}",
            tenantId,
            a.getId(),
            e.toString());
      }
    }
    return closed;
  }
}
