package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientBirthday;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.technical.PatchTestService;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import com.cursorpoc.backend.web.dto.AppointmentCreateRequest;
import com.cursorpoc.backend.web.dto.AppointmentResponse;
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
import com.cursorpoc.backend.web.dto.AppointmentUpdateRequest;
import com.cursorpoc.backend.web.dto.PageResponse;
import com.cursorpoc.backend.whatsapp.WhatsAppOutbox;
import com.cursorpoc.backend.whatsapp.WhatsAppReminderNotifier;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AppointmentService {

  private static final Set<AppointmentStatus> EDITABLE_STATUSES =
      Set.of(AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED);

  private final AppointmentRepository appointmentRepository;
  private final TenantRepository tenantRepository;
  private final ProfessionalRepository professionalRepository;
  private final SalonServiceRepository salonServiceRepository;
  private final ClientRepository clientRepository;
  private final BusinessMetrics businessMetrics;
  private final ServiceRecordRepository serviceRecordRepository;
  private final InvoiceRepository invoiceRepository;
  private final WhatsAppOutbox whatsAppOutbox;

  private final FemmeTimeProperties timeProperties;

  /** The overlap rule, shared with the availability calculation. */
  private final AppointmentConflictChecker conflictChecker;

  private final PatchTestService patchTests;
  private final TechnicalRecordAccess technicalAccess;

  public AppointmentService(
      AppointmentRepository appointmentRepository,
      TenantRepository tenantRepository,
      ProfessionalRepository professionalRepository,
      SalonServiceRepository salonServiceRepository,
      ClientRepository clientRepository,
      BusinessMetrics businessMetrics,
      FemmeTimeProperties timeProperties,
      ServiceRecordRepository serviceRecordRepository,
      InvoiceRepository invoiceRepository,
      WhatsAppOutbox whatsAppOutbox,
      PatchTestService patchTests,
      TechnicalRecordAccess technicalAccess) {
    this.patchTests = patchTests;
    this.technicalAccess = technicalAccess;
    this.whatsAppOutbox = whatsAppOutbox;
    this.serviceRecordRepository = serviceRecordRepository;
    this.invoiceRepository = invoiceRepository;
    this.timeProperties = timeProperties;
    this.appointmentRepository = appointmentRepository;
    this.conflictChecker = new AppointmentConflictChecker(appointmentRepository);
    this.tenantRepository = tenantRepository;
    this.professionalRepository = professionalRepository;
    this.salonServiceRepository = salonServiceRepository;
    this.clientRepository = clientRepository;
    this.businessMetrics = businessMetrics;
  }

  /** Maximum months of history returned by the client history endpoint. */
  public static final int CLIENT_HISTORY_MONTHS = 6;

  public static final int MIN_DURATION_MINUTES = 5;
  public static final int MAX_DURATION_MINUTES = 480;

  @Transactional(readOnly = true)
  public List<AppointmentResponse> list(
      long tenantId, Instant from, Instant to, Long professionalId, Long clientId) {
    return toResponses(
        tenantId,
        appointmentRepository.findInRangeFiltered(tenantId, from, to, professionalId, clientId));
  }

  /**
   * Returns a paged list of past appointments for a specific client within the last {@value
   * CLIENT_HISTORY_MONTHS} months, ordered by startAt DESC.
   */
  @Transactional(readOnly = true)
  public PageResponse<AppointmentResponse> listClientHistory(
      long tenantId, long clientId, int page, int size) {
    ZoneId zone = ZoneId.systemDefault();
    Instant now = Instant.now();
    Instant sixMonthsAgo =
        LocalDate.now(zone).minusMonths(CLIENT_HISTORY_MONTHS).atStartOfDay(zone).toInstant();
    PageRequest pageable = PageRequest.of(page, Math.max(1, Math.min(size, 200)));
    Page<Appointment> apptPage =
        appointmentRepository.findClientHistoryPaged(
            tenantId, clientId, sixMonthsAgo, now, pageable);
    List<AppointmentResponse> content = toResponses(tenantId, apptPage.getContent());
    return new PageResponse<>(
        content,
        apptPage.getNumber(),
        apptPage.getSize(),
        apptPage.getTotalElements(),
        apptPage.getTotalPages());
  }

  @Transactional(readOnly = true)
  public AppointmentResponse get(long tenantId, long appointmentId) {
    Appointment appointment = loadAppointmentOrThrow(tenantId, appointmentId);
    return toResponse(appointment);
  }

  @Transactional
  public AppointmentResponse create(long tenantId, AppointmentCreateRequest request) {
    return create(tenantId, request, AppointmentSource.STAFF);
  }

  /**
   * Same as {@link #create(long, AppointmentCreateRequest)}, recording where the turno came from.
   */
  @Transactional
  public AppointmentResponse create(
      long tenantId, AppointmentCreateRequest request, AppointmentSource source) {
    Tenant tenant = loadTenantOrThrow(tenantId);
    Professional professional = loadProfessionalOrThrow(tenantId, request.professionalId());
    SalonService service = loadServiceOrThrow(tenantId, request.serviceId());

    Instant startAt = parseInstant(request.startAt());
    validateStartNotInPast(startAt);
    Instant endAt =
        startAt.plusSeconds(resolveDurationMinutes(request.durationMinutes(), service) * 60L);

    validateNoOverlap(tenantId, professional.getId(), startAt, endAt, null);

    Client client = null;
    if (request.clientId() != null) {
      client = loadClientOrThrow(tenantId, request.clientId());
    }

    Appointment appointment = new Appointment();
    appointment.setTenant(tenant);
    appointment.setProfessional(professional);
    appointment.setSalonService(service);
    appointment.setClient(client);
    appointment.setStartAt(startAt);
    appointment.setEndAt(endAt);
    appointment.setStatus(AppointmentStatus.PENDING);
    appointment.setSource(source);

    appointmentRepository.save(appointment);
    businessMetrics.appointmentCreated(tenantId, professional.getId(), service.getId());
    return toResponse(appointment);
  }

  @Transactional
  public AppointmentResponse updateStatus(
      long tenantId, long appointmentId, AppointmentStatusUpdateRequest request) {
    Appointment appointment = loadAppointmentOrThrow(tenantId, appointmentId);

    AppointmentStatus newStatus = parseStatus(request.status());
    AppointmentStatus previousStatus = appointment.getStatus();

    if (newStatus == AppointmentStatus.CANCELLED) {
      appointment.setCancelReason(
          request.cancelReason() != null ? request.cancelReason().trim() : null);
    }

    appointment.setStatus(newStatus);
    if (newStatus != previousStatus && isEndOfLife(newStatus)) {
      // RSV-06: the management links already sent stop working once the turno is over.
      appointment.setManageTokenVersion(appointment.getManageTokenVersion() + 1);
    }
    appointmentRepository.save(appointment);
    if (newStatus != previousStatus) {
      recordStatusTransition(tenantId, appointment, newStatus);
      if (newStatus == AppointmentStatus.CANCELLED || newStatus == AppointmentStatus.NO_SHOW) {
        // HU-WAP-05: a reminder still waiting in the queue no longer applies.
        cancelQueuedReminder(tenantId, appointmentId, "APPOINTMENT_CANCELLED");
        releaseOpenServiceRecord(appointment);
      }
    }
    return toResponse(appointment);
  }

  private static boolean isEndOfLife(AppointmentStatus status) {
    return status == AppointmentStatus.CANCELLED
        || status == AppointmentStatus.COMPLETED
        || status == AppointmentStatus.NO_SHOW;
  }

  private void cancelQueuedReminder(long tenantId, long appointmentId, String reason) {
    whatsAppOutbox.cancelQueued(
        tenantId, appointmentId, List.of(WhatsAppReminderNotifier.PURPOSE), null, reason);
  }

  /**
   * A cancelled / no-show turno lets go of its ficha when it is still open: the ficha stays open
   * (it is not voided), keeps its other turnos and can be assigned to another turno. A charged
   * ficha keeps its link.
   */
  private void releaseOpenServiceRecord(Appointment appointment) {
    ServiceRecord record = appointment.getServiceRecord();
    if (record != null && record.getStatus() == ServiceRecordStatus.OPEN) {
      record.getAppointments().remove(appointment);
      appointment.setServiceRecord(null);
      appointmentRepository.save(appointment);
    }
  }

  /** Issue #268: counts only transitions into CANCELLED / NO_SHOW (re-saving is not counted). */
  private void recordStatusTransition(
      long tenantId, Appointment appointment, AppointmentStatus newStatus) {
    Long professionalId =
        appointment.getProfessional() != null ? appointment.getProfessional().getId() : null;
    Long serviceId =
        appointment.getSalonService() != null ? appointment.getSalonService().getId() : null;
    if (newStatus == AppointmentStatus.CANCELLED) {
      businessMetrics.appointmentCancelled(tenantId, professionalId, serviceId);
    } else if (newStatus == AppointmentStatus.NO_SHOW) {
      businessMetrics.appointmentNoShow(tenantId, professionalId, serviceId);
    }
  }

  @Transactional
  public AppointmentResponse update(
      long tenantId, long appointmentId, AppointmentUpdateRequest request) {
    Appointment appointment = loadAppointmentOrThrow(tenantId, appointmentId);

    if (!EDITABLE_STATUSES.contains(appointment.getStatus())) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "APPOINTMENT_NOT_EDITABLE");
    }

    Professional professional = loadProfessionalOrThrow(tenantId, request.professionalId());
    SalonService service = loadServiceOrThrow(tenantId, request.serviceId());

    Instant startAt = parseInstant(request.startAt());
    validateStartNotInPast(startAt);
    Instant endAt =
        startAt.plusSeconds(resolveDurationMinutes(request.durationMinutes(), service) * 60L);

    validateNoOverlap(tenantId, professional.getId(), startAt, endAt, appointmentId);

    Client client = null;
    if (request.clientId() != null) {
      client = loadClientOrThrow(tenantId, request.clientId());
    }

    // Issue #218: reminder_sent_at tracks "reminded for the CURRENT startAt" — a reschedule moves
    // the appointment to a new slot the client hasn't been reminded about yet, so reset it here
    // whenever startAt actually changes. Leaving it untouched when startAt is unchanged (e.g. only
    // the professional or service was edited) avoids sending a second, redundant reminder for the
    // same slot.
    if (!startAt.equals(appointment.getStartAt())) {
      appointment.setReminderSentAt(null);
      appointment.setClientConfirmedAt(null);
      // RSV-06: a link sent for the old time is not the link of the new one.
      appointment.setManageTokenVersion(appointment.getManageTokenVersion() + 1);
      // HU-WAP-05: a WhatsApp reminder still queued describes the old slot.
      cancelQueuedReminder(tenantId, appointmentId, "SUPERSEDED");
    }

    appointment.setProfessional(professional);
    appointment.setSalonService(service);
    appointment.setClient(client);
    appointment.setStartAt(startAt);
    appointment.setEndAt(endAt);

    appointmentRepository.save(appointment);
    return toResponse(appointment);
  }

  /** The turno's own length (5–480 min) or, when none is given, the service's duration. */
  static int resolveDurationMinutes(Integer requested, SalonService service) {
    if (requested == null) {
      return service.getDurationMinutes();
    }
    if (requested < MIN_DURATION_MINUTES || requested > MAX_DURATION_MINUTES) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "APPOINTMENT_DURATION_INVALID");
    }
    return requested;
  }

  private void validateStartNotInPast(Instant startAt) {
    if (startAt.isBefore(Instant.now())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "APPOINTMENT_START_IN_PAST");
    }
  }

  private void validateNoOverlap(
      long tenantId, long professionalId, Instant startAt, Instant endAt, Long excludeId) {
    conflictChecker.requireNoOverlap(tenantId, professionalId, startAt, endAt, excludeId);
  }

  private Appointment loadAppointmentOrThrow(long tenantId, long id) {
    return appointmentRepository
        .findByIdAndTenant_Id(id, tenantId)
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "APPOINTMENT_NOT_FOUND"));
  }

  private Tenant loadTenantOrThrow(long tenantId) {
    return tenantRepository
        .findById(tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND"));
  }

  private Professional loadProfessionalOrThrow(long tenantId, long professionalId) {
    return professionalRepository
        .findByIdAndTenant_Id(professionalId, tenantId)
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "PROFESSIONAL_NOT_FOUND"));
  }

  private SalonService loadServiceOrThrow(long tenantId, long serviceId) {
    return salonServiceRepository
        .findByIdAndTenant_Id(serviceId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "SERVICE_NOT_FOUND"));
  }

  private Client loadClientOrThrow(long tenantId, long clientId) {
    return clientRepository
        .findByIdAndTenant_Id(clientId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
  }

  private static Instant parseInstant(String value) {
    try {
      return Instant.parse(value);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_FORMAT");
    }
  }

  private static AppointmentStatus parseStatus(String value) {
    try {
      return AppointmentStatus.valueOf(value.toUpperCase());
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_APPOINTMENT_STATUS");
    }
  }

  private List<AppointmentResponse> toResponses(long tenantId, List<Appointment> appointments) {
    Map<Long, Long> invoiceIds = new HashMap<>();
    if (!appointments.isEmpty()) {
      List<Long> ids = appointments.stream().map(Appointment::getId).toList();
      for (Object[] row :
          invoiceRepository.findInvoiceIdsByAppointmentIds(tenantId, ids, InvoiceStatus.ISSUED)) {
        invoiceIds.put((Long) row[0], (Long) row[1]);
      }
    }
    // HU-FTE-06 criterio 7: the alert type of every client of the range, in batch.
    Map<Long, PatchTestService.AlertTypes> alerts = Map.of();
    if (!appointments.isEmpty() && technicalAccess.isEnabled(tenantId)) {
      alerts =
          patchTests.alertTypes(
              tenantId,
              appointments.stream()
                  .filter(a -> a.getClient() != null)
                  .map(a -> a.getClient().getId())
                  .collect(java.util.stream.Collectors.toSet()));
    }
    final Map<Long, PatchTestService.AlertTypes> byClient = alerts;
    return appointments.stream()
        .map(
            a -> {
              AppointmentResponse r = toResponse(a, recordIdOf(a), invoiceIds.get(a.getId()));
              PatchTestService.AlertTypes t =
                  a.getClient() == null ? null : byClient.get(a.getClient().getId());
              if (t == null) {
                return r;
              }
              return r.withPatchAlert(
                  a.getSalonService().isRequiresPatchTest() ? t.whenTestRequired() : t.otherwise());
            })
        .toList();
  }

  private AppointmentResponse toResponse(Appointment a) {
    Long recordId = recordIdOf(a);
    Long invoiceId = null;
    for (Object[] row :
        invoiceRepository.findInvoiceIdsByAppointmentIds(
            a.getTenant().getId(), List.of(a.getId()), InvoiceStatus.ISSUED)) {
      invoiceId = (Long) row[1];
    }
    return toResponse(a, recordId, invoiceId);
  }

  /** The turno's ficha id (the lazy reference needs no extra query), or null. */
  private static Long recordIdOf(Appointment a) {
    return a.getServiceRecord() != null ? a.getServiceRecord().getId() : null;
  }

  private AppointmentResponse toResponse(Appointment a, Long serviceRecordId, Long invoiceId) {
    String clientName = null;
    Long clientId = null;
    if (a.getClient() != null) {
      clientId = a.getClient().getId();
      clientName = a.getClient().getFullName();
    }
    return new AppointmentResponse(
        a.getId(),
        clientId,
        clientName,
        a.getProfessional().getId(),
        a.getProfessional().getDisplayName(),
        a.getSalonService().getId(),
        a.getSalonService().getName(),
        (int) java.time.Duration.between(a.getStartAt(), a.getEndAt()).toMinutes(),
        a.getStartAt().toString(),
        a.getEndAt().toString(),
        a.getStatus().name(),
        a.getCancelReason(),
        a.getReminderSentAt() != null ? a.getReminderSentAt().toString() : null,
        a.getClient() != null
            && ClientBirthday.isBirthdayOn(
                a.getClient().getBirthdayDay(),
                a.getClient().getBirthdayMonth(),
                a.getStartAt().atZone(timeProperties.zoneId()).toLocalDate()),
        serviceRecordId,
        invoiceId,
        a.getSource().name());
  }
}
