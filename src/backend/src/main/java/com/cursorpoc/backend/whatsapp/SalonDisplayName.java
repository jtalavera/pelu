package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import org.springframework.stereotype.Component;

/**
 * The salon's name as people read it: its fantasy name (Business Settings → «Nombre de fantasía»),
 * else the business name (razón social) of its profile, else the tenant's name. That is how the
 * salon is shown everywhere except on fiscal documents, which keep the razón social. The shared
 * WhatsApp number is Flowbit's, so every message must name the salon in its text (decision D9).
 */
@Component
public class SalonDisplayName {

  private final BusinessProfileRepository businessProfiles;

  public SalonDisplayName(BusinessProfileRepository businessProfiles) {
    this.businessProfiles = businessProfiles;
  }

  public String of(long tenantId, Tenant tenant) {
    return businessProfiles
        .findByTenantId(tenantId)
        .map(SalonDisplayName::fromProfile)
        .orElseGet(tenant::getName);
  }

  /** Name for a salon whose profile is already loaded; {@code fallback} when it has no name. */
  public static String pick(BusinessProfile profile, String fallback) {
    String name = fromProfile(profile);
    return name != null ? name : fallback;
  }

  /** Fantasy name, else business name (trimmed); {@code null} when the profile has neither. */
  public static String fromProfile(BusinessProfile profile) {
    if (profile == null) {
      return null;
    }
    String fantasy = profile.getSifenFantasyName();
    if (fantasy != null && !fantasy.isBlank()) {
      return fantasy.trim();
    }
    String legal = profile.getBusinessName();
    return legal != null && !legal.isBlank() ? legal.trim() : null;
  }
}
