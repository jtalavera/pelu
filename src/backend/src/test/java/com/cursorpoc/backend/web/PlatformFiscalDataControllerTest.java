package com.cursorpoc.backend.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.domain.AuditLog;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.AuditLogService;
import com.cursorpoc.backend.service.BusinessProfileService;
import com.cursorpoc.backend.service.SifenGeographicCatalogService;
import com.cursorpoc.backend.web.dto.TenantFiscalDataRequest;
import com.cursorpoc.backend.web.dto.TenantFiscalDataResponse;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** HU-83: only the platform reads and saves a salon's fiscal data; real changes are audited. */
@ExtendWith(MockitoExtension.class)
class PlatformFiscalDataControllerTest {

  private static final long TENANT_ID = 7L;

  private static final FemmeUserPrincipal ROOT =
      new FemmeUserPrincipal(1L, null, "root@pelu", UserRole.PLATFORM_ADMIN, null);
  private static final FemmeUserPrincipal TENANT_ADMIN =
      new FemmeUserPrincipal(2L, TENANT_ID, "admin@salon.test", UserRole.ADMIN, null);

  @Mock private BusinessProfileService businessProfileService;
  @Mock private AuditLogService auditLogService;
  @Mock private SifenGeographicCatalogService catalogService;

  private PlatformFiscalDataController controller;

  @BeforeEach
  void setUp() {
    controller =
        new PlatformFiscalDataController(businessProfileService, auditLogService, catalogService);
  }

  private static TenantFiscalDataResponse data(String ruc, String activityCode) {
    return new TenantFiscalDataResponse(
        ruc,
        "INDIVIDUAL",
        activityCode,
        "Peluqueria",
        "12",
        "CENTRAL",
        "5044",
        "FERNANDO DE LA MORA",
        null,
        null);
  }

  private static TenantFiscalDataRequest request(String ruc, String activityCode, String reason) {
    return new TenantFiscalDataRequest(
        ruc,
        "INDIVIDUAL",
        activityCode,
        "Peluqueria",
        "12",
        "CENTRAL",
        "5044",
        "FERNANDO DE LA MORA",
        reason);
  }

  @Test
  void get_returnsTheDataWithWhoChangedItLast() {
    when(businessProfileService.getFiscalData(TENANT_ID)).thenReturn(data("80000005-6", "96020"));
    AuditLog last = new AuditLog();
    last.setUserEmail("root@pelu");
    last.setCreatedAt(Instant.parse("2026-12-12T10:00:00Z"));
    when(auditLogService.lastAction(TENANT_ID, "tenants", "fiscal-data"))
        .thenReturn(Optional.of(last));

    TenantFiscalDataResponse response = controller.get(ROOT, TENANT_ID);

    assertThat(response.ruc()).isEqualTo("80000005-6");
    assertThat(response.lastChangedBy()).isEqualTo("root@pelu");
    assertThat(response.lastChangedAt()).isEqualTo(Instant.parse("2026-12-12T10:00:00Z"));
  }

  @Test
  void get_withoutAnyPriorChangeHasNoLastChange() {
    when(businessProfileService.getFiscalData(TENANT_ID)).thenReturn(data("80000005-6", "96020"));
    when(auditLogService.lastAction(anyLong(), any(), any())).thenReturn(Optional.empty());

    TenantFiscalDataResponse response = controller.get(ROOT, TENANT_ID);

    assertThat(response.lastChangedAt()).isNull();
    assertThat(response.lastChangedBy()).isNull();
  }

  @Test
  void save_recordsTheChangeInTheSalonsTrailWithTheReason() {
    when(businessProfileService.getFiscalData(TENANT_ID)).thenReturn(data("80000005-6", "96020"));
    when(businessProfileService.updateFiscalData(eq(TENANT_ID), any()))
        .thenReturn(data("80000005-6", "96021"));
    when(auditLogService.lastAction(anyLong(), any(), any())).thenReturn(Optional.empty());

    controller.save(ROOT, TENANT_ID, request("80000005-6", "96021", "  Cambio de actividad  "));

    verify(auditLogService)
        .recordPlatformAction(
            ROOT, TENANT_ID, "tenants", "fiscal-data", "7", "Cambio de actividad");
  }

  @Test
  void save_withoutRealChangeLeavesNoTrace() {
    when(businessProfileService.getFiscalData(TENANT_ID)).thenReturn(data("80000005-6", "96020"));
    when(businessProfileService.updateFiscalData(eq(TENANT_ID), any()))
        .thenReturn(data("80000005-6", "96020"));
    when(auditLogService.lastAction(anyLong(), any(), any())).thenReturn(Optional.empty());

    controller.save(ROOT, TENANT_ID, request("80000005-6", "96020", "sin cambios"));

    verify(auditLogService, never())
        .recordPlatformAction(any(), anyLong(), any(), any(), any(), any());
  }

  @Test
  void save_rejectsAReasonOverTheLimit() {
    String longReason = "x".repeat(501);

    assertThatThrownBy(
            () -> controller.save(ROOT, TENANT_ID, request("80000005-6", "96020", longReason)))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getReason()).isEqualTo("FISCAL_REASON_TOO_LONG");
            });
    verify(businessProfileService, never()).updateFiscalData(anyLong(), any());
  }

  @Test
  void localities_searchesTheSharedCatalogForThePlatformAdmin() {
    when(catalogService.search("fer", 20)).thenReturn(java.util.List.of());

    assertThat(controller.localities(ROOT, TENANT_ID, "fer")).isEmpty();
    verify(catalogService).search("fer", 20);
  }

  @Test
  void onlyThePlatformAdminMayReadOrSave() {
    assertThatThrownBy(() -> controller.get(TENANT_ADMIN, TENANT_ID))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    assertThatThrownBy(
            () -> controller.save(TENANT_ADMIN, TENANT_ID, request("80000005-6", "96021", null)))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    assertThatThrownBy(() -> controller.get(null, TENANT_ID))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
    assertThatThrownBy(() -> controller.localities(TENANT_ADMIN, TENANT_ID, "fer"))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    verifyNoInteractions(businessProfileService, auditLogService, catalogService);
  }
}
