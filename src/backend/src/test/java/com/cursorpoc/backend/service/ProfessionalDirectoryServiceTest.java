package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;

import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalBreak;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.ProfessionalBreakRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.web.dto.ProfessionalBreakRequest;
import com.cursorpoc.backend.web.dto.ProfessionalScheduleRequest;
import com.cursorpoc.backend.web.dto.ProfessionalUpsertRequest;
import java.time.LocalTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class ProfessionalDirectoryServiceTest {

  @Mock private TenantRepository tenantRepository;
  @Mock private ProfessionalRepository professionalRepository;
  @Mock private ProfessionalScheduleRepository professionalScheduleRepository;
  @Mock private ProfessionalBreakRepository professionalBreakRepository;
  @Mock private ProfessionalAccessService professionalAccessService;
  @Mock private SharedDeviceService sharedDeviceService;
  @Mock private org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;

  @InjectMocks private ProfessionalDirectoryService service;

  private Tenant tenant;
  private final AtomicLong ids = new AtomicLong(1);

  @BeforeEach
  void setUp() {
    tenant = new Tenant();
    tenant.setId(1L);
    tenant.setName("Demo");
    lenient().when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    lenient()
        .when(professionalAccessService.info(any(Professional.class)))
        .thenReturn(
            new ProfessionalAccessService.AccessInfo(
                ProfessionalAccessService.AccessStatus.NO_ACCESS, null, null, null, null));

    lenient()
        .when(professionalRepository.save(any(Professional.class)))
        .thenAnswer(
            inv -> {
              Professional p = inv.getArgument(0);
              if (p.getId() == null) {
                p.setId(ids.getAndIncrement());
              }
              return p;
            });
    lenient()
        .when(professionalScheduleRepository.save(any(ProfessionalSchedule.class)))
        .thenAnswer(
            inv -> {
              ProfessionalSchedule s = inv.getArgument(0);
              if (s.getId() == null) {
                s.setId(ids.getAndIncrement());
              }
              return s;
            });
  }

  @Test
  void create_trimsName_andSetsActive() {
    lenient()
        .when(professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(1L))
        .thenReturn(List.of());

    var req =
        new ProfessionalUpsertRequest(
            "  Ana Gomez  ", "  555  ", "  ana@example.com ", null, null, null);

    var res = service.create(1L, req, Locale.ENGLISH);
    assertThat(res.fullName()).isEqualTo("ANA GOMEZ");
    assertThat(res.active()).isTrue();
    assertThat(res.phone()).isEqualTo("555");
  }

  @Test
  void create_rejectsBlankName() {
    var req = new ProfessionalUpsertRequest("   ", null, null, null, null, null);
    assertThatThrownBy(() -> service.create(1L, req, Locale.ENGLISH))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void create_rejectsInvalidPhotoDataUrlFormat() {
    lenient()
        .when(
            professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(anyLong()))
        .thenReturn(List.of());

    var req =
        new ProfessionalUpsertRequest(
            "Ana Gomez", null, null, "data:image/bmp;base64,QUFB", null, null);
    assertThatThrownBy(() -> service.create(1L, req, Locale.ENGLISH))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void create_acceptsJpegDataUrl() {
    lenient()
        .when(
            professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(anyLong()))
        .thenReturn(List.of());

    var req =
        new ProfessionalUpsertRequest(
            "Ana Gomez", null, null, "data:image/jpeg;base64,abc", null, null);
    var res = service.create(1L, req, Locale.ENGLISH);
    assertThat(res.fullName()).isEqualTo("ANA GOMEZ");
    assertThat(res.photoDataUrl()).startsWith("data:image/jpeg;base64,");
  }

  @Test
  void updateSchedules_rejectsOverlappingSchedules() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));

    var schedules =
        List.of(
            new ProfessionalScheduleRequest((short) 1, LocalTime.of(9, 0), LocalTime.of(12, 0)),
            new ProfessionalScheduleRequest((short) 1, LocalTime.of(11, 0), LocalTime.of(13, 0)));

    assertThatThrownBy(() -> service.updateSchedules(1L, 10L, schedules))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void updateSchedules_rejectsInvalidRange() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));

    var schedules =
        List.of(
            new ProfessionalScheduleRequest((short) 2, LocalTime.of(12, 0), LocalTime.of(12, 0)));

    assertThatThrownBy(() -> service.updateSchedules(1L, 10L, schedules))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void updateSchedules_acceptsEmptySchedule() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));
    lenient()
        .when(professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(10L))
        .thenReturn(List.of());

    var res = service.updateSchedules(1L, 10L, List.of());
    assertThat(res.active()).isTrue();
  }

  @Test
  void updateSchedules_acceptsValidSchedule() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));

    var saved =
        List.of(
            new ProfessionalScheduleRequest((short) 1, LocalTime.of(9, 0), LocalTime.of(17, 0)));
    lenient()
        .when(professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(10L))
        .thenReturn(List.of());

    var res = service.updateSchedules(1L, 10L, saved);
    assertThat(res.active()).isTrue();
  }

  @Test
  void deactivate_setsActiveFalse() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));
    lenient()
        .when(professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(10L))
        .thenReturn(List.of());

    var res = service.deactivate(1L, 10L);
    assertThat(res.active()).isFalse();
  }

  @Test
  void activate_setsActiveTrue() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(false);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));
    lenient()
        .when(professionalScheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(10L))
        .thenReturn(List.of());

    var res = service.activate(1L, 10L);
    assertThat(res.active()).isTrue();
  }

  // HU-79: the daily break

  private Professional ana() {
    Professional p = new Professional();
    p.setId(10L);
    p.setTenant(tenant);
    p.setFullName("Ana");
    p.setActive(true);
    lenient().when(professionalRepository.findByIdAndTenant_Id(10L, 1L)).thenReturn(Optional.of(p));
    return p;
  }

  private static ProfessionalBreakRequest lunch(
      LocalTime from, LocalTime to, String label, List<Short> days) {
    return new ProfessionalBreakRequest(true, from, to, label, days);
  }

  private String codeOf(ProfessionalBreakRequest request) {
    return ((ResponseStatusException)
            org.junit.jupiter.api.Assertions.assertThrows(
                ResponseStatusException.class, () -> service.updateBreak(1L, 10L, request)))
        .getReason();
  }

  @Test
  void updateBreak_savesTheBreakWithItsDays() {
    ana();

    var res =
        service.updateBreak(
            1L,
            10L,
            lunch(
                LocalTime.of(12, 0),
                LocalTime.of(13, 0),
                "  Almuerzo ",
                List.of((short) 1, (short) 5)));

    assertThat(res.dailyBreak()).isNotNull();
    assertThat(res.dailyBreak().label()).isEqualTo("Almuerzo");
    assertThat(res.dailyBreak().days()).containsExactly((short) 1, (short) 5);
    verify(professionalBreakRepository).save(any(ProfessionalBreak.class));
  }

  @Test
  void updateBreak_disabledRemovesIt() {
    ana();

    var res =
        service.updateBreak(1L, 10L, new ProfessionalBreakRequest(false, null, null, null, null));

    assertThat(res.dailyBreak()).isNull();
    verify(professionalBreakRepository).deleteByProfessionalId(10L);
  }

  @Test
  void updateBreak_rejectsInvalidBreaks() {
    ana();

    assertThat(codeOf(lunch(LocalTime.of(13, 0), LocalTime.of(12, 0), null, List.of((short) 1))))
        .isEqualTo("INVALID_BREAK_RANGE");
    assertThat(codeOf(lunch(LocalTime.of(12, 0), LocalTime.of(12, 0), null, List.of((short) 1))))
        .isEqualTo("INVALID_BREAK_RANGE");
    assertThat(codeOf(lunch(null, LocalTime.of(12, 0), null, List.of((short) 1))))
        .isEqualTo("INVALID_BREAK_RANGE");
    assertThat(codeOf(lunch(LocalTime.of(12, 0), LocalTime.of(13, 0), null, List.of())))
        .isEqualTo("BREAK_DAYS_REQUIRED");
    assertThat(codeOf(lunch(LocalTime.of(12, 0), LocalTime.of(13, 0), null, List.of((short) 8))))
        .isEqualTo("INVALID_DAY_OF_WEEK");
    assertThat(
            codeOf(
                lunch(
                    LocalTime.of(12, 0), LocalTime.of(13, 0), "x".repeat(41), List.of((short) 1))))
        .isEqualTo("BREAK_LABEL_TOO_LONG");
  }
}
