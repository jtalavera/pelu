package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FiscalStampRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.web.dto.DashboardResponse;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * HU-118 — «Turnos de hoy» counts what the Agenda shows (pending, confirmed, in progress and
 * completed); cancelled and no-show turnos are reported apart in {@code unattended}.
 */
@ExtendWith(MockitoExtension.class)
class DashboardServiceTodayAppointmentsTest {

  @Mock private AppointmentRepository appointmentRepository;
  @Mock private ClientRepository clientRepository;
  @Mock private InvoiceRepository invoiceRepository;
  @Mock private FiscalStampRepository fiscalStampRepository;
  @Mock private BusinessProfileService businessProfileService;
  @Mock private SifenNumberVoidingService sifenNumberVoidingService;

  private DashboardService dashboardService;

  @BeforeEach
  void setUp() {
    FemmeTimeProperties time = new FemmeTimeProperties();
    time.setBusinessZoneId(ZoneId.of("America/Asuncion").getId());
    dashboardService =
        new DashboardService(
            time,
            appointmentRepository,
            clientRepository,
            invoiceRepository,
            fiscalStampRepository,
            businessProfileService,
            sifenNumberVoidingService);
    lenient().when(businessProfileService.isRucReadyForInvoicing(1L)).thenReturn(true);
    lenient()
        .when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.empty());
    lenient()
        .when(clientRepository.findActiveClientsWithLastCompletedVisit(eq(1L), any()))
        .thenReturn(List.of());
  }

  private void countToday(AppointmentStatus status, long count) {
    lenient()
        .when(
            appointmentRepository
                .countByTenant_IdAndStatusAndStartAtGreaterThanEqualAndStartAtLessThan(
                    eq(1L), eq(status), any(), any()))
        .thenReturn(count);
  }

  @Test
  void totalCountsOnlyWhatTheAgendaShowsAndCancelledOrNoShowGoApart() {
    countToday(AppointmentStatus.PENDING, 2);
    countToday(AppointmentStatus.CONFIRMED, 2);
    countToday(AppointmentStatus.IN_PROGRESS, 1);
    countToday(AppointmentStatus.COMPLETED, 3);
    countToday(AppointmentStatus.CANCELLED, 3);
    countToday(AppointmentStatus.NO_SHOW, 1);

    DashboardResponse.AppointmentSummary a = dashboardService.build(1L).appointmentsToday();

    assertThat(a.pending()).isEqualTo(2);
    assertThat(a.confirmed()).isEqualTo(2);
    assertThat(a.total()).isEqualTo(8);
    assertThat(a.unattended()).isEqualTo(4);
  }

  @Test
  void unattendedIsZeroWhenNothingWasCancelledOrMissed() {
    countToday(AppointmentStatus.PENDING, 1);
    countToday(AppointmentStatus.CONFIRMED, 3);

    DashboardResponse.AppointmentSummary a = dashboardService.build(1L).appointmentsToday();

    assertThat(a.total()).isEqualTo(4);
    assertThat(a.unattended()).isZero();
  }
}
