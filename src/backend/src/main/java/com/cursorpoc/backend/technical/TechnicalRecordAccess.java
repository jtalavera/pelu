package com.cursorpoc.backend.technical;

import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.FeatureFlagService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Gate of the technical record (Épica B, RT-01). The flag is {@code TECHNICAL_RECORD}, OFF globally
 * and enabled per tier or tenant (effective value = global AND tier AND tenant). Every
 * authenticated call of the feature answers {@code 403 TECHNICAL_RECORD_DISABLED} when it is off.
 *
 * <p>Unlike online booking, the technical record is used by the professional too — also from a
 * shared device with a PIN session — so any user of a salon passes this gate; what each role may do
 * is decided by {@code ProfessionalAccessPolicy} (which routes) and the controllers (which rows).
 */
@Component
public class TechnicalRecordAccess {

  public static final String FLAG = "TECHNICAL_RECORD";

  private final FeatureFlagService featureFlagService;

  public TechnicalRecordAccess(FeatureFlagService featureFlagService) {
    this.featureFlagService = featureFlagService;
  }

  public boolean isEnabled(long tenantId) {
    return featureFlagService.isEnabled(FLAG, tenantId);
  }

  /** The caller's salon, or {@code 401}/{@code 403}: signed in, with a salon, flag on. */
  public long requireEnabled(FemmeUserPrincipal principal) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (!principal.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    if (!isEnabled(principal.getTenantId())) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, FLAG + "_DISABLED");
    }
    return principal.getTenantId();
  }
}
