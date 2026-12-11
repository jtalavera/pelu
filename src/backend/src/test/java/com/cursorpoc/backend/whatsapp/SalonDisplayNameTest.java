package com.cursorpoc.backend.whatsapp;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.domain.BusinessProfile;
import org.junit.jupiter.api.Test;

/** The salon is named by its fantasy name; the razón social is only the fallback. */
class SalonDisplayNameTest {

  private static BusinessProfile profile(String businessName, String fantasyName) {
    BusinessProfile p = new BusinessProfile();
    p.setBusinessName(businessName);
    p.setSifenFantasyName(fantasyName);
    return p;
  }

  @Test
  void fantasyNameWinsOverTheBusinessName() {
    assertThat(SalonDisplayName.fromProfile(profile("Demo Salon S.A.", "  Femme Studio ")))
        .isEqualTo("Femme Studio");
  }

  @Test
  void blankFantasyNameFallsBackToTheBusinessName() {
    assertThat(SalonDisplayName.fromProfile(profile(" Demo Salon S.A. ", "   ")))
        .isEqualTo("Demo Salon S.A.");
    assertThat(SalonDisplayName.fromProfile(profile("Demo Salon S.A.", null)))
        .isEqualTo("Demo Salon S.A.");
  }

  @Test
  void pickUsesTheFallbackWhenTheProfileHasNoName() {
    assertThat(SalonDisplayName.pick(null, "Tenant")).isEqualTo("Tenant");
    assertThat(SalonDisplayName.pick(profile(" ", null), "Tenant")).isEqualTo("Tenant");
  }
}
