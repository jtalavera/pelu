package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.BookingOtpService.Channel;
import com.cursorpoc.backend.booking.BookingOtpService.Verified;
import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.service.AvailabilityService.RangeSlot;
import com.cursorpoc.backend.service.ClientService;
import com.cursorpoc.backend.web.dto.ClientRequest;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-05, the transaction that turns a verified request into a turno. Inside ONE transaction and
 * under the professional's row lock (D5): the limit of future turnos, the slot is checked again
 * with every rule of the availability, the client is linked or created (D2), the turno is saved
 * with its OWN contact (criterio 9), the code is consumed and the notice is queued. If anything
 * fails nothing is kept, the code stays usable and the person can pick another time.
 */
@Service
public class OnlineBookingBooker {

  private static final Logger log = LoggerFactory.getLogger(OnlineBookingBooker.class);
  private static final List<AppointmentStatus> ACTIVE =
      List.of(
          AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.IN_PROGRESS);
  private static final int ALTERNATIVES = 3;

  /** Consent source stored on a client created online (column holds 16 characters). */
  static final String CONSENT_SOURCE = "ONLINE_BOOKING";

  /** What was booked, for the answer and the audit. */
  public record Result(PublicBookingDtos.Booked booked, long appointmentId) {}

  /** The person's data as validated by the confirmation. */
  public record Person(
      String fullName,
      String phone,
      String email,
      String note,
      boolean optIn,
      BookingOrigin origin) {}

  private final PublicBookingService publicService;
  private final BookingSettingsRepository settingsRepository;
  private final BusinessProfileRepository businessProfiles;
  private final ProfessionalRepository professionals;
  private final AppointmentRepository appointments;
  private final ClientRepository clients;
  private final ClientService clientService;
  private final TenantRepository tenants;
  private final BookingOtpService otpService;
  private final OnlineBookingNotices notices;
  private final ManageLinks links;
  private final SalonBookingMailer salonMailer;

  public OnlineBookingBooker(
      PublicBookingService publicService,
      BookingSettingsRepository settingsRepository,
      BusinessProfileRepository businessProfiles,
      ProfessionalRepository professionals,
      AppointmentRepository appointments,
      ClientRepository clients,
      ClientService clientService,
      TenantRepository tenants,
      BookingOtpService otpService,
      OnlineBookingNotices notices,
      ManageLinks links,
      SalonBookingMailer salonMailer) {
    this.publicService = publicService;
    this.settingsRepository = settingsRepository;
    this.businessProfiles = businessProfiles;
    this.professionals = professionals;
    this.appointments = appointments;
    this.clients = clients;
    this.clientService = clientService;
    this.tenants = tenants;
    this.otpService = otpService;
    this.notices = notices;
    this.links = links;
    this.salonMailer = salonMailer;
  }

  @Transactional
  public Result book(
      OpenSalon salon,
      Verified verified,
      Person person,
      long serviceId,
      Long professionalId,
      Instant startAt) {
    long tenantId = salon.tenantId();
    BookingSettings settings =
        settingsRepository
            .findByTenantId(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_NOT_FOUND"));

    // Limit of future turnos for this phone (RSV-02).
    long active =
        appointments.countFutureByContactPhone(tenantId, person.phone(), Instant.now(), ACTIVE);
    if (active >= settings.getMaxFutureAppointments()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_LIMIT_REACHED");
    }

    SalonService service = publicService.bookableService(salon, serviceId);
    RangeSlot first =
        publicService
            .slotAt(salon, serviceId, professionalId, startAt)
            .orElseThrow(() -> lost(salon, serviceId, professionalId, startAt));

    // D5: one booking of her time at a time, then look again with her turnos as they really are.
    Professional professional =
        professionals
            .lockByIdAndTenant(first.professionalId(), tenantId)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "BOOKING_PROFESSIONAL_NOT_FOUND"));
    publicService
        .slotAt(salon, serviceId, professional.getId(), startAt)
        .orElseThrow(() -> lost(salon, serviceId, professionalId, startAt));

    // WhatsApp consent only counts when the phone itself was verified by a WhatsApp code.
    boolean optIn = person.optIn() && verified.channel() == Channel.WHATSAPP;
    Client client = linkOrCreateClient(tenantId, verified, person, optIn);

    Appointment appt = new Appointment();
    appt.setTenant(tenants.getReferenceById(tenantId));
    appt.setClient(client);
    appt.setProfessional(professional);
    appt.setSalonService(service);
    appt.setStartAt(startAt);
    appt.setEndAt(startAt.plus(Duration.ofMinutes(service.getDurationMinutes())));
    appt.setStatus(
        settings.isRequireApproval() ? AppointmentStatus.PENDING : AppointmentStatus.CONFIRMED);
    appt.setSource(AppointmentSource.ONLINE);
    appt.setContactPhone(person.phone());
    appt.setContactEmail(person.email());
    appt.setContactWhatsappOptIn(optIn);
    appt.setBookingNote(person.note());
    appt.setBookedAt(Instant.now());
    appt.setBookingOrigin(person.origin() == null ? null : person.origin().key());
    if (appt.getStatus() == AppointmentStatus.PENDING) {
      appt.setRequestedAt(Instant.now());
    }
    appointments.saveAndFlush(appt);

    otpService.consume(verified.otpId());
    notices.send(salon, appt, person.fullName(), optIn);
    salonMailer.requestReceived(appt, appt.getStatus() == AppointmentStatus.PENDING);

    String address =
        settings.isShowAddress()
            ? businessProfiles.findByTenantId(tenantId).map(b -> b.getAddress()).orElse(null)
            : null;
    log.info(
        "BOOKING online appointment created tenantId={} appointmentId={} status={}",
        tenantId,
        appt.getId(),
        appt.getStatus());
    return new Result(
        new PublicBookingDtos.Booked(
            true,
            appt.getStatus().name(),
            salon.businessName(),
            service.getName(),
            professional.getDisplayName(),
            first.date().toString(),
            first.time().toString(),
            startAt.toString(),
            appt.getEndAt().toString(),
            address == null || address.isBlank() ? null : address.trim(),
            links.url(appt).orElse(null)),
        appt.getId());
  }

  private SlotNoLongerAvailableException lost(
      OpenSalon salon, long serviceId, Long professionalId, Instant startAt) {
    List<PublicBookingDtos.SlotItem> closest =
        publicService.nearest(salon, serviceId, professionalId, startAt, ALTERNATIVES).stream()
            .map(
                s ->
                    new PublicBookingDtos.SlotItem(
                        s.date().toString(),
                        s.time().toString(),
                        s.startAt().toString(),
                        s.professionalId(),
                        s.professionalName()))
            .toList();
    return new SlotNoLongerAvailableException(closest);
  }

  /**
   * D2: the turno links to an active client only when the VERIFIED contact (phone or email) AND the
   * normalized name match; nothing of hers is changed. Otherwise a new client is created with the
   * channel {@code RESERVA_ONLINE}, carrying the phone, the email and the consent given here.
   */
  private Client linkOrCreateClient(
      long tenantId, Verified verified, Person person, boolean optIn) {
    String wanted = normalizeName(person.fullName());
    List<Client> candidates =
        verified.channel() == Channel.EMAIL
            ? clients.findActiveByEmail(tenantId, verified.email())
            : clients.findActiveByPhoneTail(tenantId, tail(verified.phone()));
    for (Client c : candidates) {
      boolean contactMatches =
          verified.channel() == Channel.EMAIL
              || com.cursorpoc.backend.util.PhoneNumberNormalizer.normalize(c.getPhone())
                  .map(verified.phone()::equals)
                  .orElse(false);
      if (contactMatches && wanted.equals(normalizeName(c.getFullName()))) {
        return c;
      }
    }
    var created =
        clientService.create(
            tenantId,
            new ClientRequest(
                person.fullName(),
                // The Clientes form only accepts «(0981) 123-456»: store the booking's
                // international
                // number in that shape, or the ficha cannot be edited afterwards.
                com.cursorpoc.backend.util.PhoneNumberNormalizer.toLocalDisplay(person.phone()),
                person.email(),
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                person.origin() == null ? "RESERVA_ONLINE" : person.origin().clientChannel(),
                person.origin() == null ? null : person.origin().clientChannelOther()));
    Client client =
        clients
            .findByIdAndTenant_Id(created.id(), tenantId)
            .orElseThrow(() -> new IllegalStateException("client just created is missing"));
    if (optIn) {
      client.setWhatsappOptIn(true);
      client.setWhatsappOptInAt(Instant.now());
      client.setWhatsappOptInSource(CONSENT_SOURCE);
      client.setWhatsappOptInPhone(person.phone());
      client.setWhatsappOptOutAt(null);
      clients.save(client);
    }
    return client;
  }

  static String tail(String e164) {
    String digits = e164.replaceAll("\\D", "");
    return digits.length() <= 7 ? digits : digits.substring(digits.length() - 7);
  }

  /** Upper case, no accents, single spaces: «María Pérez» equals «MARIA PEREZ». */
  static String normalizeName(String name) {
    String noMarks =
        Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "");
    return noMarks.trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
  }
}
