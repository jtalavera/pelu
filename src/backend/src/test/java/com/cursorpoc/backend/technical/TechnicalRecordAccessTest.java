package com.cursorpoc.backend.technical;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.FeatureFlagService;
import com.cursorpoc.backend.web.TechnicalRecordController;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Épica B, B0: the gate of the technical record — flag per salon, any user of a salon passes. */
class TechnicalRecordAccessTest {

  private final FeatureFlagService flags = mock(FeatureFlagService.class);
  private final TechnicalRecordAccess access = new TechnicalRecordAccess(flags);

  private static FemmeUserPrincipal admin(long tenantId) {
    return new FemmeUserPrincipal(
        1L, tenantId, "admin@salon.test", UserRole.ADMIN, null, false, null, 1);
  }

  private static FemmeUserPrincipal pin(long tenantId) {
    return new FemmeUserPrincipal(
        3L, tenantId, "pro@salon.test", UserRole.PROFESSIONAL, 9L, false, 4L, 1);
  }

  private void assertRejected(Runnable call, int status, String code) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode().value()).isEqualTo(status);
              assertThat(e.getReason()).isEqualTo(code);
            });
  }

  @Test
  void theFlagIsTheOneOfTheSpec() {
    assertThat(TechnicalRecordAccess.FLAG).isEqualTo("TECHNICAL_RECORD");
  }

  @Test
  void offForTheSalon_answers403WithTheFlagCode() {
    when(flags.isEnabled("TECHNICAL_RECORD", 7L)).thenReturn(false);

    assertRejected(() -> access.requireEnabled(admin(7L)), 403, "TECHNICAL_RECORD_DISABLED");
    assertRejected(() -> access.requireEnabled(pin(7L)), 403, "TECHNICAL_RECORD_DISABLED");
    assertThat(access.isEnabled(7L)).isFalse();
  }

  @Test
  void onForTheSalon_everyUserOfThatSalonPasses_includingAProfessionalOnASharedDevice() {
    when(flags.isEnabled("TECHNICAL_RECORD", 7L)).thenReturn(true);

    assertThat(access.requireEnabled(admin(7L))).isEqualTo(7L);
    assertThat(access.requireEnabled(pin(7L))).isEqualTo(7L);
  }

  @Test
  void theFlagIsPerSalon() {
    when(flags.isEnabled("TECHNICAL_RECORD", 7L)).thenReturn(true);
    when(flags.isEnabled("TECHNICAL_RECORD", 8L)).thenReturn(false);

    assertThat(access.requireEnabled(admin(7L))).isEqualTo(7L);
    assertRejected(() -> access.requireEnabled(admin(8L)), 403, "TECHNICAL_RECORD_DISABLED");
  }

  @Test
  void noSession_is401_andAUserWithoutASalon_is403() {
    assertRejected(() -> access.requireEnabled(null), 401, "UNAUTHORIZED");
    FemmeUserPrincipal platform =
        new FemmeUserPrincipal(
            5L, null, "platform@x.test", UserRole.PLATFORM_ADMIN, null, false, null, 1);
    assertRejected(() -> access.requireEnabled(platform), 403, "FORBIDDEN");
  }

  @Test
  void theSkeletonEndpointAnswersEnabledOnlyWhenTheFlagIsOn() {
    TechnicalRecordController controller = new TechnicalRecordController(access);
    when(flags.isEnabled("TECHNICAL_RECORD", 7L)).thenReturn(true);
    assertThat(controller.access(admin(7L))).containsEntry("enabled", true);

    when(flags.isEnabled("TECHNICAL_RECORD", 7L)).thenReturn(false);
    assertRejected(() -> controller.access(admin(7L)), 403, "TECHNICAL_RECORD_DISABLED");
  }
}
