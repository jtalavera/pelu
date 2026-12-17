package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.AuditLogService;
import com.cursorpoc.backend.service.BusinessProfileService;
import com.cursorpoc.backend.service.SifenGeographicCatalogService;
import com.cursorpoc.backend.service.SifenGeographicLocality;
import com.cursorpoc.backend.web.dto.TenantFiscalDataRequest;
import com.cursorpoc.backend.web.dto.TenantFiscalDataResponse;
import java.util.List;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-83: a salon's fiscal data (RUC, taxpayer type, economic activity, SIFEN department and city)
 * belongs to the platform (HU-82). From the tenant dialog, the Platform Admin reads and saves it
 * here without entering the salon. Each real change is recorded in the salon's audit trail under
 * the Platform Admin's name, with the optional reason given.
 */
@RestController
@RequestMapping("/api/platform/tenants/{id}/fiscal-data")
public class PlatformFiscalDataController {

  private static final Logger log = LoggerFactory.getLogger(PlatformFiscalDataController.class);

  static final int MAX_REASON_LENGTH = 500;

  private static final int LOCALITY_SEARCH_LIMIT = 20;

  private final BusinessProfileService businessProfileService;
  private final AuditLogService auditLogService;
  private final SifenGeographicCatalogService catalogService;

  public PlatformFiscalDataController(
      BusinessProfileService businessProfileService,
      AuditLogService auditLogService,
      SifenGeographicCatalogService catalogService) {
    this.businessProfileService = businessProfileService;
    this.auditLogService = auditLogService;
    this.catalogService = catalogService;
  }

  /**
   * The department/city picker of the fiscal form. The tenant-side catalog ({@code
   * /api/sifen/geographic-localities}) needs a tenant-bound token, which the Platform Admin does
   * not have in the console, so the same catalog is offered here.
   */
  @GetMapping("/localities")
  public List<SifenGeographicLocality> localities(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @RequestParam(name = "q", required = false, defaultValue = "") String q) {
    return runList(principal, id, () -> catalogService.search(q, LOCALITY_SEARCH_LIMIT));
  }

  @GetMapping
  public TenantFiscalDataResponse get(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    return run(
        principal, "GET", id, () -> withLastChange(id, businessProfileService.getFiscalData(id)));
  }

  @PutMapping
  public TenantFiscalDataResponse save(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @RequestBody TenantFiscalDataRequest request) {
    return run(
        principal,
        "PUT",
        id,
        () -> {
          String reason = request.reason() == null ? null : request.reason().trim();
          if (reason != null && reason.length() > MAX_REASON_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "FISCAL_REASON_TOO_LONG");
          }
          TenantFiscalDataResponse before = businessProfileService.getFiscalData(id);
          TenantFiscalDataResponse after = businessProfileService.updateFiscalData(id, request);
          // Saving what is already there leaves no trace: the trail only holds real changes.
          if (!before.sameFiscalDataAs(after)) {
            auditLogService.recordPlatformAction(
                principal,
                id,
                AuditLogService.FISCAL_DATA_RESOURCE,
                AuditLogService.FISCAL_DATA_OPERATION,
                String.valueOf(id),
                reason == null || reason.isEmpty() ? null : reason);
          }
          return withLastChange(id, after);
        });
  }

  private TenantFiscalDataResponse withLastChange(long id, TenantFiscalDataResponse data) {
    return auditLogService
        .lastAction(id, AuditLogService.FISCAL_DATA_RESOURCE, AuditLogService.FISCAL_DATA_OPERATION)
        .map(row -> data.withLastChange(row.getCreatedAt(), row.getUserEmail()))
        .orElse(data);
  }

  private static <T> T runList(FemmeUserPrincipal principal, long tenantId, Supplier<T> action) {
    return guarded(principal, "GET", "/localities", tenantId, action);
  }

  private static TenantFiscalDataResponse run(
      FemmeUserPrincipal principal,
      String method,
      long tenantId,
      Supplier<TenantFiscalDataResponse> action) {
    return guarded(principal, method, "", tenantId, action);
  }

  private static <T> T guarded(
      FemmeUserPrincipal principal,
      String method,
      String suffix,
      long tenantId,
      Supplier<T> action) {
    String route = method + " /api/platform/tenants/{id}/fiscal-data" + suffix;
    if (principal == null) {
      log.error("{} tenantId={} status=401 - no principal", route, tenantId);
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (principal.getRole() != UserRole.PLATFORM_ADMIN) {
      log.error(
          "{} tenantId={} status=403 - role={} is not PLATFORM_ADMIN",
          route,
          tenantId,
          principal.getRole().name());
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    log.info("{} adminUserId={} tenantId={}", route, principal.getUserId(), tenantId);
    try {
      T response = action.get();
      log.info("{} adminUserId={} tenantId={} status=200", route, principal.getUserId(), tenantId);
      return response;
    } catch (ResponseStatusException ex) {
      log.error(
          "{} adminUserId={} tenantId={} status={} error={}",
          route,
          principal.getUserId(),
          tenantId,
          ex.getStatusCode().value(),
          ex.getReason());
      throw ex;
    }
  }
}
