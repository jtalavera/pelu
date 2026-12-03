package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.technical.PatchTestService;
import com.cursorpoc.backend.technical.PatchTestService.Alerts;
import com.cursorpoc.backend.technical.PatchTestService.AllergyUpdate;
import com.cursorpoc.backend.technical.PatchTestService.AllergyView;
import com.cursorpoc.backend.technical.PatchTestService.PatchTestItem;
import com.cursorpoc.backend.technical.PatchTestService.PatchTestRequest;
import com.cursorpoc.backend.technical.PatchTestService.SettingsUpdate;
import com.cursorpoc.backend.technical.PatchTestService.SettingsView;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-06: allergies, patch tests and their alerts (health data, RT-08). The administrator and
 * the professional read and register them (the professional never gets personal data from here);
 * the salon's settings are administrator-only. Everything sits behind the {@code TECHNICAL_RECORD}
 * flag, answers for the caller's own salon, and logs request and response (CLAUDE.md). Edits are
 * audited by {@code AuditLogFilter}; the body is never stored.
 */
@RestController
public class PatchTestController {

  private static final Logger log = LoggerFactory.getLogger(PatchTestController.class);
  private static final String BASE = "/api/clients/{clientId}";
  private static final String SETTINGS = "/api/settings/patch-tests";

  private final PatchTestService service;
  private final TechnicalRecordAccess access;

  public PatchTestController(PatchTestService service, TechnicalRecordAccess access) {
    this.service = service;
    this.access = access;
  }

  @GetMapping(BASE + "/allergies")
  public AllergyView allergies(
      @AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long clientId) {
    return run(
        p, "GET " + BASE + "/allergies", clientId, false, t -> service.allergies(t, clientId));
  }

  @PutMapping(BASE + "/allergies")
  public AllergyView putAllergies(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long clientId,
      @RequestBody AllergyUpdate body) {
    return run(
        p,
        "PUT " + BASE + "/allergies",
        clientId,
        false,
        t -> service.putAllergies(t, clientId, p.getUserId(), body));
  }

  @GetMapping(BASE + "/patch-tests")
  public List<PatchTestItem> patchTests(
      @AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long clientId) {
    return run(
        p, "GET " + BASE + "/patch-tests", clientId, false, t -> service.patchTests(t, clientId));
  }

  @PostMapping(BASE + "/patch-tests")
  public PatchTestItem addPatchTest(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long clientId,
      @RequestBody PatchTestRequest body) {
    return run(
        p,
        "POST " + BASE + "/patch-tests",
        clientId,
        false,
        t -> service.addPatchTest(t, clientId, p.getUserId(), body));
  }

  /** «Cargado por error»: the row stays, with the reason. */
  @PostMapping(BASE + "/patch-tests/{testId}/void")
  public PatchTestItem voidPatchTest(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long clientId,
      @PathVariable long testId,
      @RequestBody Map<String, String> body) {
    return run(
        p,
        "POST " + BASE + "/patch-tests/{testId}/void",
        clientId,
        false,
        t ->
            service.markAsMistake(
                t, clientId, testId, p.getUserId(), body == null ? null : body.get("reason")));
  }

  @GetMapping(BASE + "/alerts")
  public Alerts alerts(@AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long clientId) {
    return run(p, "GET " + BASE + "/alerts", clientId, false, t -> service.alerts(t, clientId));
  }

  @GetMapping(SETTINGS)
  public SettingsView settings(@AuthenticationPrincipal FemmeUserPrincipal p) {
    return run(p, "GET " + SETTINGS, null, true, service::settings);
  }

  @PutMapping(SETTINGS)
  public SettingsView putSettings(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody SettingsUpdate body) {
    return run(p, "PUT " + SETTINGS, null, true, t -> service.updateSettings(t, body));
  }

  private <T> T run(
      FemmeUserPrincipal p,
      String route,
      Long clientId,
      boolean adminOnly,
      java.util.function.LongFunction<T> call) {
    long tenantId = access.requireEnabled(p);
    if (adminOnly && p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    log.info("{} tenantId={} clientId={}", route, tenantId, clientId);
    try {
      T out = call.apply(tenantId);
      log.info("{} tenantId={} clientId={} status=200", route, tenantId, clientId);
      return out;
    } catch (ResponseStatusException e) {
      log.error(
          "{} tenantId={} clientId={} status={} error={}",
          route,
          tenantId,
          clientId,
          e.getStatusCode().value(),
          e.getReason());
      throw e;
    }
  }
}
