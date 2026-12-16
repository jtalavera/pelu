package com.cursorpoc.backend.quota;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.WhatsAppUsageDailyRepository;
import com.cursorpoc.backend.whatsapp.PlatformAlertService;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * The invoices quota only ever ALERTS: a warning near the quota, an alert once it is exceeded
 * (voided invoices are in the count), and nothing — not even an exception — that could stop the
 * emission.
 */
class UsageQuotaInvoicesTest {

  private static final long TENANT = 7L;

  private InvoiceRepository invoices;
  private PlatformAlertService alerts;
  private UsageQuotaService quota;

  @BeforeEach
  void setUp() {
    invoices = mock(InvoiceRepository.class);
    alerts = mock(PlatformAlertService.class);
    UsageQuotaConfigRepository configs = mock(UsageQuotaConfigRepository.class);
    UsageQuotaConfig cfg = new UsageQuotaConfig();
    cfg.setInvoicesMonthlyPerSalon(10);
    cfg.setWarnPercent(80);
    when(configs.findById(UsageQuotaConfig.ID)).thenReturn(Optional.of(cfg));
    TenantUsageQuotaRepository overrides = mock(TenantUsageQuotaRepository.class);
    when(overrides.findById(anyLong())).thenReturn(Optional.empty());
    TenantRepository tenants = mock(TenantRepository.class);
    Tenant t = new Tenant();
    t.setName("Salón Facturas");
    when(tenants.findById(TENANT)).thenReturn(Optional.of(t));
    quota =
        new UsageQuotaService(
            configs,
            overrides,
            mock(WhatsAppUsageDailyRepository.class),
            invoices,
            tenants,
            alerts,
            new FemmeTimeProperties(),
            500,
            0);
  }

  private void usedThisMonth(long n) {
    when(invoices.countIssuedBetween(eq(TENANT), any(Instant.class), any(Instant.class)))
        .thenReturn(n);
  }

  @Test
  void belowTheWarningThresholdNothingHappens() {
    usedThisMonth(7); // 70 %
    quota.onInvoiceIssued(TENANT);
    verify(alerts, never()).raise(any(), any(), any());
  }

  @Test
  void atTheWarningThresholdAndAtTheQuotaItWarns_withoutSayingExceeded() {
    for (long n : new long[] {8, 10}) {
      usedThisMonth(n);
      quota.onInvoiceIssued(TENANT);
    }
    verify(alerts, org.mockito.Mockito.times(2))
        .raise(eq(UsageQuotaService.INVOICES_WARN), any(), any());
    verify(alerts, never()).raise(eq(UsageQuotaService.INVOICES_EXCEEDED), any(), any());
  }

  @Test
  void aboveTheQuotaItAlertsTheOwners_andVoidedInvoicesAreInTheCount() {
    usedThisMonth(11);
    quota.onInvoiceIssued(TENANT);
    verify(alerts)
        .raise(
            eq(UsageQuotaService.INVOICES_EXCEEDED),
            org.mockito.ArgumentMatchers.startsWith("salon:" + TENANT + ":"),
            org.mockito.ArgumentMatchers.contains("Salón Facturas"));
  }

  @Test
  void aFailureWhileCheckingNeverEscapes_soTheEmissionIsNeverCut() {
    when(invoices.countIssuedBetween(anyLong(), any(), any()))
        .thenThrow(new IllegalStateException("db down"));
    assertThatCode(() -> quota.onInvoiceIssued(TENANT)).doesNotThrowAnyException();
  }
}
