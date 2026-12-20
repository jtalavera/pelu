package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.SalonChangeNotices;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.AppointmentService;
import com.cursorpoc.backend.web.dto.AppointmentCreateRequest;
import com.cursorpoc.backend.web.dto.AppointmentResponse;
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
import com.cursorpoc.backend.web.dto.AppointmentUpdateRequest;
import com.cursorpoc.backend.web.dto.PageResponse;
import jakarta.validation.Valid;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/appointments")
public class AppointmentController {

  private static final Logger log = LoggerFactory.getLogger(AppointmentController.class);

  static final String NOT_OWN_APPOINTMENT = "APPOINTMENT_NOT_OWNED_BY_PROFESSIONAL";

  private final AppointmentService appointmentService;
  private final SalonChangeNotices changeNotices;

  public AppointmentController(
      AppointmentService appointmentService, SalonChangeNotices changeNotices) {
    this.appointmentService = appointmentService;
    this.changeNotices = changeNotices;
  }

  /** Paged client appointment history (past, ≤6 months). Used by the client detail page. */
  @GetMapping("/history")
  public PageResponse<AppointmentResponse> history(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam Long clientId,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "10") int size) {
    requirePrincipal(principal);
    log.info(
        "GET /api/appointments/history tenantId={} clientId={} page={} size={}",
        principal.getTenantId(),
        clientId,
        page,
        size);
    PageResponse<AppointmentResponse> response =
        appointmentService.listClientHistory(principal.getTenantId(), clientId, page, size);
    log.info(
        "GET /api/appointments/history tenantId={} status=200 total={}",
        principal.getTenantId(),
        response.totalElements());
    return response;
  }

  @GetMapping
  public List<AppointmentResponse> list(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam String from,
      @RequestParam String to,
      @RequestParam(required = false) Long professionalId,
      @RequestParam(required = false) Long clientId) {
    requirePrincipal(principal);
    Instant fromInstant = parseInstantParam(from, "from");
    Instant toInstant = parseInstantParam(to, "to");
    // Issue #38 follow-up: professionals see every professional's agenda (and may filter by
    // professional like an admin); editing stays restricted to their own appointments.
    return appointmentService.list(
        principal.getTenantId(), fromInstant, toInstant, professionalId, clientId);
  }

  @GetMapping("/{id}")
  public AppointmentResponse get(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    requirePrincipal(principal);
    return appointmentService.get(principal.getTenantId(), id);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public AppointmentResponse create(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @Valid @RequestBody AppointmentCreateRequest request) {
    requirePrincipal(principal);
    requireOwnProfessional(principal, request.professionalId());
    AppointmentResponse created = appointmentService.create(principal.getTenantId(), request);
    // HU-110: the client hears of the turno the salon booked for her.
    changeNotices.afterCreate(principal.getTenantId(), created);
    return created;
  }

  @PatchMapping("/{id}/status")
  public AppointmentResponse updateStatus(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody AppointmentStatusUpdateRequest request) {
    requirePrincipal(principal);
    requireOwnAppointment(principal, id);
    long tenantId = principal.getTenantId();
    AppointmentResponse before = appointmentService.get(tenantId, id);
    AppointmentResponse after = appointmentService.updateStatus(tenantId, id, request);
    // HU-WAP-04 criterio 10: the client hears of a cancellation made from the agenda.
    changeNotices.afterStatusChange(tenantId, before, after);
    return after;
  }

  @PutMapping("/{id}")
  public AppointmentResponse update(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody AppointmentUpdateRequest request) {
    requirePrincipal(principal);
    // Both the appointment being edited and its (possibly new) professional must be her own, so
    // a professional can neither edit someone else's appointment nor take it over / hand hers off.
    requireOwnAppointment(principal, id);
    requireOwnProfessional(principal, request.professionalId());
    long tenantId = principal.getTenantId();
    AppointmentResponse before = appointmentService.get(tenantId, id);
    AppointmentResponse after = appointmentService.update(tenantId, id, request);
    // HU-WAP-04 criterio 10: the client hears of a new time, professional or service.
    changeNotices.afterEdit(tenantId, before, after);
    return after;
  }

  /** HU-24 AC-8/10: a professional only books for herself. No-op for any other role. */
  private static void requireOwnProfessional(FemmeUserPrincipal principal, Long professionalId) {
    if (principal.getRole() != UserRole.PROFESSIONAL) {
      return;
    }
    Long ownId = principal.getProfessionalId();
    if (ownId == null || !ownId.equals(professionalId)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, NOT_OWN_APPOINTMENT);
    }
  }

  /** HU-24 AC-11 (issue #38 follow-up): a professional only modifies her own appointments. */
  private void requireOwnAppointment(FemmeUserPrincipal principal, long appointmentId) {
    if (principal.getRole() != UserRole.PROFESSIONAL) {
      return;
    }
    AppointmentResponse existing = appointmentService.get(principal.getTenantId(), appointmentId);
    requireOwnProfessional(principal, existing.professionalId());
  }

  private static void requirePrincipal(FemmeUserPrincipal principal) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
  }

  private static Instant parseInstantParam(String value, String paramName) {
    try {
      return Instant.parse(value);
    } catch (Exception e) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "INVALID_DATE_FORMAT_" + paramName.toUpperCase());
    }
  }
}
