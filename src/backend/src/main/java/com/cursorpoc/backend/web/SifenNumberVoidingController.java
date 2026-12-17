package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.SifenNumberVoidingService;
import com.cursorpoc.backend.web.dto.PagedSifenNumberVoidingResponse;
import com.cursorpoc.backend.web.dto.SifenNumberVoidingCreateRequest;
import com.cursorpoc.backend.web.dto.SifenNumberVoidingEventResponse;
import com.cursorpoc.backend.web.dto.SifenNumberVoidingResolveRequest;
import com.cursorpoc.backend.web.dto.SifenNumberVoidingSubmitRequest;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** RT-25 (Hardening_SIFEN.md). */
@RestController
@RequestMapping("/api/sifen/number-voiding")
public class SifenNumberVoidingController {

  private static final Logger log = LoggerFactory.getLogger(SifenNumberVoidingController.class);

  private final SifenNumberVoidingService service;
  private final AppUserRepository appUserRepository;

  public SifenNumberVoidingController(
      SifenNumberVoidingService service, AppUserRepository appUserRepository) {
    this.service = service;
    this.appUserRepository = appUserRepository;
  }

  @GetMapping
  public PagedSifenNumberVoidingResponse list(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "10") int size,
      @RequestParam(required = false) String filter,
      @RequestParam(required = false) String q) {
    requirePrincipal(principal);
    long tenantId = principal.getTenantId();
    SifenNumberVoidingService.ListFilter listFilter =
        SifenNumberVoidingService.ListFilter.parse(filter);
    log.info(
        "GET /api/sifen/number-voiding method=GET tenantId={} page={} size={} filter={}",
        tenantId,
        page,
        size,
        listFilter);
    PagedSifenNumberVoidingResponse out =
        service.listForTenant(tenantId, page, size, listFilter, q);
    log.info(
        "GET /api/sifen/number-voiding tenantId={} status=200 total={}",
        tenantId,
        out.totalElements());
    return out;
  }

  @PostMapping
  public SifenNumberVoidingEventResponse create(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @Valid @RequestBody SifenNumberVoidingCreateRequest request) {
    requireTenantAdmin(principal);
    long tenantId = principal.getTenantId();
    log.info("POST /api/sifen/number-voiding method=POST tenantId={}", tenantId);
    try {
      SifenNumberVoidingEventResponse out =
          service.createManual(tenantId, request.rangeFrom(), request.rangeTo(), request.reason());
      log.info("POST /api/sifen/number-voiding tenantId={} status=200", tenantId);
      return out;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/sifen/number-voiding tenantId={} status={}", tenantId, ex.getStatusCode());
      throw ex;
    }
  }

  @PostMapping("/{id}/submit")
  public SifenNumberVoidingEventResponse submit(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable long id,
      @Valid @RequestBody SifenNumberVoidingSubmitRequest request) {
    requireTenantAdmin(principal);
    long tenantId = principal.getTenantId();
    log.info("POST /api/sifen/number-voiding/{}/submit method=POST tenantId={}", id, tenantId);
    try {
      SifenNumberVoidingEventResponse out = service.submit(tenantId, id, request.reason());
      log.info("POST /api/sifen/number-voiding/{}/submit tenantId={} status=200", id, tenantId);
      return out;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/sifen/number-voiding/{}/submit tenantId={} status={}",
          id,
          tenantId,
          ex.getStatusCode());
      throw ex;
    }
  }

  /** HU-80: declares a rejected voiding resolved outside the app. Nothing goes to SIFEN. */
  @PostMapping("/{id}/resolve")
  public SifenNumberVoidingEventResponse resolve(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable long id,
      @Valid @RequestBody SifenNumberVoidingResolveRequest request) {
    requireTenantAdmin(principal);
    long tenantId = principal.getTenantId();
    log.info("POST /api/sifen/number-voiding/{}/resolve method=POST tenantId={}", id, tenantId);
    try {
      SifenNumberVoidingEventResponse out =
          service.resolveManually(
              tenantId, id, request.reasonCode(), request.detail(), displayName(principal));
      log.info("POST /api/sifen/number-voiding/{}/resolve tenantId={} status=200", id, tenantId);
      return out;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/sifen/number-voiding/{}/resolve tenantId={} status={}",
          id,
          tenantId,
          ex.getStatusCode());
      throw ex;
    }
  }

  /** HU-80: undoes a manual resolution — the voiding is rejected and actionable again. */
  @PostMapping("/{id}/reopen")
  public SifenNumberVoidingEventResponse reopen(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable long id) {
    requireTenantAdmin(principal);
    long tenantId = principal.getTenantId();
    log.info("POST /api/sifen/number-voiding/{}/reopen method=POST tenantId={}", id, tenantId);
    try {
      SifenNumberVoidingEventResponse out = service.reopen(tenantId, id);
      log.info("POST /api/sifen/number-voiding/{}/reopen tenantId={} status=200", id, tenantId);
      return out;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/sifen/number-voiding/{}/reopen tenantId={} status={}",
          id,
          tenantId,
          ex.getStatusCode());
      throw ex;
    }
  }

  /** The administrator's full name (falls back to the login e-mail). */
  private String displayName(FemmeUserPrincipal principal) {
    return appUserRepository
        .findById(principal.getUserId())
        .map(AppUser::getFullName)
        .filter(name -> name != null && !name.isBlank())
        .orElse(principal.getUsername());
  }

  private static void requirePrincipal(FemmeUserPrincipal principal) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
  }

  private static void requireTenantAdmin(FemmeUserPrincipal principal) {
    requirePrincipal(principal);
    if (principal.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
  }
}
