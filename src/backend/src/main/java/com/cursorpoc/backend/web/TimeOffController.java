package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.TimeOffService;
import com.cursorpoc.backend.web.dto.CalendarBlockResponse;
import com.cursorpoc.backend.web.dto.TimeOffConflictResponse;
import com.cursorpoc.backend.web.dto.TimeOffRequest;
import com.cursorpoc.backend.web.dto.TimeOffResponse;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-01: absences of professionals ({@code /api/time-off}), closures of the salon ({@code
 * /api/salon-closures}) and what the calendar shades ({@code /api/calendar-blocks}). Only the
 * administrator creates, edits or deletes; the tenant is always the caller's own. A professional
 * reaches nothing but {@code calendar-blocks} (see {@code ProfessionalAccessPolicy}).
 */
@RestController
@RequestMapping("/api")
public class TimeOffController {

  private static final Logger log = LoggerFactory.getLogger(TimeOffController.class);

  private final TimeOffService service;

  public TimeOffController(TimeOffService service) {
    this.service = service;
  }

  // ── Absences ───────────────────────────────────────────────────────────────────────────────

  @GetMapping("/time-off")
  public List<TimeOffResponse> listTimeOff(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to,
      @RequestParam(required = false) Long professionalId) {
    long tenantId = admin(p);
    log.info("GET /api/time-off method=GET tenantId={}", tenantId);
    List<TimeOffResponse> out = service.listTimeOff(tenantId, from, to, professionalId);
    log.info("GET /api/time-off method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @PostMapping("/time-off")
  @ResponseStatus(HttpStatus.CREATED)
  public TimeOffResponse createTimeOff(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody TimeOffRequest body) {
    long tenantId = admin(p);
    log.info("POST /api/time-off method=POST tenantId={}", tenantId);
    TimeOffResponse out = service.createTimeOff(tenantId, body);
    log.info("POST /api/time-off method=POST tenantId={} status=201", tenantId);
    return out;
  }

  @PutMapping("/time-off/{id}")
  public TimeOffResponse updateTimeOff(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long id,
      @RequestBody TimeOffRequest body) {
    long tenantId = admin(p);
    log.info("PUT /api/time-off/{id} method=PUT tenantId={}", tenantId);
    TimeOffResponse out = service.updateTimeOff(tenantId, id, body);
    log.info("PUT /api/time-off/{id} method=PUT tenantId={} status=200", tenantId);
    return out;
  }

  @DeleteMapping("/time-off/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteTimeOff(@AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long id) {
    long tenantId = admin(p);
    log.info("DELETE /api/time-off/{id} method=DELETE tenantId={}", tenantId);
    service.deleteTimeOff(tenantId, id);
    log.info("DELETE /api/time-off/{id} method=DELETE tenantId={} status=204", tenantId);
  }

  /**
   * The turnos a block like this would fall on, to show BEFORE saving it. A read, so a GET: the
   * period comes as query parameters (days or instants, like the request body). No professional =
   * the whole salon (a closure).
   */
  @GetMapping("/time-off/conflicts")
  public List<TimeOffConflictResponse> conflicts(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @RequestParam(required = false) Long professionalId,
      @RequestParam(defaultValue = "false") boolean allDay,
      @RequestParam(required = false) String startDate,
      @RequestParam(required = false) String endDate,
      @RequestParam(required = false) String startAt,
      @RequestParam(required = false) String endAt) {
    long tenantId = admin(p);
    log.info("GET /api/time-off/conflicts method=GET tenantId={}", tenantId);
    List<TimeOffConflictResponse> out =
        service.conflicts(
            tenantId,
            new TimeOffRequest(
                professionalId, allDay, startDate, endDate, startAt, endAt, null, null));
    log.info("GET /api/time-off/conflicts method=GET tenantId={} status=200", tenantId);
    return out;
  }

  // ── Closures ───────────────────────────────────────────────────────────────────────────────

  @GetMapping("/salon-closures")
  public List<TimeOffResponse> listClosures(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to) {
    long tenantId = admin(p);
    log.info("GET /api/salon-closures method=GET tenantId={}", tenantId);
    List<TimeOffResponse> out = service.listClosures(tenantId, from, to);
    log.info("GET /api/salon-closures method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @PostMapping("/salon-closures")
  @ResponseStatus(HttpStatus.CREATED)
  public TimeOffResponse createClosure(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody TimeOffRequest body) {
    long tenantId = admin(p);
    log.info("POST /api/salon-closures method=POST tenantId={}", tenantId);
    TimeOffResponse out = service.createClosure(tenantId, body);
    log.info("POST /api/salon-closures method=POST tenantId={} status=201", tenantId);
    return out;
  }

  @PutMapping("/salon-closures/{id}")
  public TimeOffResponse updateClosure(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long id,
      @RequestBody TimeOffRequest body) {
    long tenantId = admin(p);
    log.info("PUT /api/salon-closures/{id} method=PUT tenantId={}", tenantId);
    TimeOffResponse out = service.updateClosure(tenantId, id, body);
    log.info("PUT /api/salon-closures/{id} method=PUT tenantId={} status=200", tenantId);
    return out;
  }

  @DeleteMapping("/salon-closures/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteClosure(@AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long id) {
    long tenantId = admin(p);
    log.info("DELETE /api/salon-closures/{id} method=DELETE tenantId={}", tenantId);
    service.deleteClosure(tenantId, id);
    log.info("DELETE /api/salon-closures/{id} method=DELETE tenantId={} status=204", tenantId);
  }

  // ── What the calendar shades ───────────────────────────────────────────────────────────────

  /**
   * The blocks of the visible range. The administrator sees every block with its reason; a
   * professional (also on a shared device) sees only her own absences and the closures, as «not
   * available», with no reason or note.
   */
  @GetMapping("/calendar-blocks")
  public List<CalendarBlockResponse> calendarBlocks(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @RequestParam String from,
      @RequestParam String to) {
    if (p == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (!p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    long tenantId = p.getTenantId();
    boolean admin = p.getRole() == UserRole.ADMIN;
    log.info("GET /api/calendar-blocks method=GET tenantId={}", tenantId);
    List<CalendarBlockResponse> out =
        service.calendarBlocks(tenantId, from, to, admin, p.getProfessionalId());
    log.info("GET /api/calendar-blocks method=GET tenantId={} status=200", tenantId);
    return out;
  }

  private static long admin(FemmeUserPrincipal p) {
    if (p == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (!p.hasTenant() || p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    return p.getTenantId();
  }
}
