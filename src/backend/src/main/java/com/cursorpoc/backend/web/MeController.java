package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.AuthService;
import com.cursorpoc.backend.web.dto.ChangePasswordRequest;
import com.cursorpoc.backend.web.dto.MeProfileResponse;
import com.cursorpoc.backend.web.dto.MeProfileUpdateRequest;
import com.cursorpoc.backend.web.dto.MeResponse;
import com.cursorpoc.backend.whatsapp.SalonDisplayName;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class MeController {

  private static final Logger log = LoggerFactory.getLogger(MeController.class);

  private final ProfessionalRepository professionalRepository;
  private final AppUserRepository appUserRepository;
  private final TenantRepository tenantRepository;
  private final BusinessProfileRepository businessProfileRepository;
  private final PasswordEncoder passwordEncoder;

  public MeController(
      ProfessionalRepository professionalRepository,
      AppUserRepository appUserRepository,
      TenantRepository tenantRepository,
      BusinessProfileRepository businessProfileRepository,
      PasswordEncoder passwordEncoder) {
    this.professionalRepository = professionalRepository;
    this.appUserRepository = appUserRepository;
    this.tenantRepository = tenantRepository;
    this.businessProfileRepository = businessProfileRepository;
    this.passwordEncoder = passwordEncoder;
  }

  @GetMapping("/me")
  public MeResponse me(@AuthenticationPrincipal FemmeUserPrincipal principal) {
    log.info("GET /api/me tenantId={}", principal == null ? "null" : principal.getTenantIdOrNull());
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    // HU-35: PLATFORM_ADMIN has no tenant and no linked Professional — getProfessionalId() is
    // always null for that role, so this branch is naturally skipped without a tenant lookup.
    MeProfileResponse profile = null;
    if (principal.getProfessionalId() != null) {
      profile =
          professionalRepository
              .findByIdAndTenant_Id(principal.getProfessionalId(), principal.getTenantId())
              .map(
                  p ->
                      new MeProfileResponse(
                          p.getFullName(),
                          p.getPhone(),
                          p.getEmail(),
                          p.getAddress(),
                          p.getPhotoDataUrl()))
              .orElse(null);
    }

    Tenant tenant =
        principal.getTenantIdOrNull() == null
            ? null
            : tenantRepository.findById(principal.getTenantIdOrNull()).orElse(null);
    String tenantName =
        tenant == null
            ? null
            : businessProfileRepository
                .findByTenantId(tenant.getId())
                .map(p -> SalonDisplayName.pick(p, tenant.getName()))
                .orElse(tenant.getName());
    String skin = tenant == null ? null : tenant.getSkin().name();

    // HU-41 follow-up: unified human name — the linked Professional's name when there is one,
    // otherwise the AppUser's own full name (set by an invited ADMIN at activation).
    String fullName =
        profile != null
            ? profile.fullName()
            : appUserRepository
                .findById(principal.getUserId())
                .map(AppUser::getFullName)
                .orElse(null);

    MeResponse resp =
        new MeResponse(
            principal.getUserId(),
            principal.getTenantIdOrNull(),
            tenantName,
            principal.getUsername(),
            fullName,
            principal.getRole().name(),
            principal.getProfessionalId(),
            profile,
            principal.isImpersonation(),
            principal.isPinSession(),
            skin);
    log.info("GET /api/me tenantId={} status=200", principal.getTenantIdOrNull());
    return resp;
  }

  @PutMapping("/me/profile")
  public ResponseEntity<MeProfileResponse> updateProfile(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestBody MeProfileUpdateRequest request) {
    log.info(
        "PUT /api/me/profile tenantId={}",
        principal == null ? "null" : principal.getTenantIdOrNull());
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }

    if (principal.getProfessionalId() == null) {
      // Admin without linked Professional (incl. the tenant-less PLATFORM_ADMIN): the only editable
      // field is the human name stored on the AppUser itself.
      String newName = request.fullName() == null ? "" : request.fullName().trim();
      if (newName.isBlank()) {
        log.error(
            "PUT /api/me/profile tenantId={} status=400 - FULL_NAME_REQUIRED",
            principal.getTenantIdOrNull());
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "FULL_NAME_REQUIRED");
      }
      AppUser user =
          appUserRepository
              .findById(principal.getUserId())
              .orElseThrow(
                  () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
      user.setFullName(newName);
      appUserRepository.save(user);
      log.info("PUT /api/me/profile tenantId={} status=200", principal.getTenantIdOrNull());
      return ResponseEntity.ok(new MeProfileResponse(user.getFullName(), null, null, null, null));
    }

    Professional professional =
        professionalRepository
            .findByIdAndTenant_Id(principal.getProfessionalId(), principal.getTenantId())
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "PROFESSIONAL_NOT_FOUND"));

    if (request.fullName() != null && !request.fullName().isBlank()) {
      professional.setFullName(request.fullName().trim());
    }
    if (request.phone() != null) {
      professional.setPhone(request.phone().trim().isEmpty() ? null : request.phone().trim());
    }
    if (request.email() != null) {
      professional.setEmail(request.email().trim().isEmpty() ? null : request.email().trim());
    }
    if (request.address() != null) {
      professional.setAddress(request.address().trim().isEmpty() ? null : request.address().trim());
    }
    if (request.photoDataUrl() != null) {
      professional.setPhotoDataUrl(
          request.photoDataUrl().isEmpty() ? null : request.photoDataUrl());
    }
    professionalRepository.save(professional);

    MeProfileResponse resp =
        new MeProfileResponse(
            professional.getFullName(),
            professional.getPhone(),
            professional.getEmail(),
            professional.getAddress(),
            professional.getPhotoDataUrl());
    log.info("PUT /api/me/profile tenantId={} status=200", principal.getTenantId());
    return ResponseEntity.ok(resp);
  }

  @PostMapping("/me/change-password")
  public ResponseEntity<Void> changePassword(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestBody ChangePasswordRequest request) {
    log.info(
        "POST /api/me/change-password tenantId={}",
        principal == null ? "null" : principal.getTenantIdOrNull());
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }

    if (principal.isImpersonation()) {
      // Issue #310: the impersonation token's user is the Platform Admin — changing "my" password
      // from inside a tenant would silently change the Platform Admin's own credentials.
      log.error(
          "POST /api/me/change-password tenantId={} status=403 - impersonation session",
          principal.getTenantIdOrNull());
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "IMPERSONATION_ACTION_NOT_ALLOWED");
    }

    String newPassword = request.newPassword();
    AuthService.validatePasswordStrength(newPassword);

    AppUser user =
        appUserRepository
            .findById(principal.getUserId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

    user.setPasswordHash(passwordEncoder.encode(newPassword));
    appUserRepository.save(user);

    log.info("POST /api/me/change-password tenantId={} status=200", principal.getTenantIdOrNull());
    return ResponseEntity.noContent().build();
  }
}
