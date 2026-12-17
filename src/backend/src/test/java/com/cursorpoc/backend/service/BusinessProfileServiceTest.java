package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.web.dto.BusinessProfileUpdateRequest;
import com.cursorpoc.backend.web.dto.TenantFiscalDataRequest;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class BusinessProfileServiceTest {

  @Mock private TenantRepository tenantRepository;
  @Mock private BusinessProfileRepository businessProfileRepository;

  @InjectMocks private BusinessProfileService service;

  private BusinessProfile profile;

  @BeforeEach
  void setUp() {
    Tenant tenant = new Tenant();
    tenant.setId(5L);
    tenant.setName("Salon");
    profile = new BusinessProfile();
    profile.setTenant(tenant);
    profile.setTenantId(5L);
    profile.setBusinessName("Salon");
    lenient().when(businessProfileRepository.findByTenantId(5L)).thenReturn(Optional.of(profile));
  }

  @Test
  void update_rejectsInvalidRuc() {
    var req = new BusinessProfileUpdateRequest("Salon X", "not-a-ruc", null, null, null, null);
    assertThatThrownBy(() -> service.update(5L, req, true))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void update_acceptsValidRucAndClearsLogoWhenBlank() {
    var req =
        new BusinessProfileUpdateRequest("Salon X", "80000005-6", "Addr", "021", "a@b.com", "");
    service.update(5L, req, true);
    assertThat(profile.getRuc()).isEqualTo("80000005-6");
    assertThat(profile.getLogoDataUrl()).isNull();
  }

  @Test
  void update_persistsSifenFantasyName_andReturnsItInTheResponse() {
    var req =
        new BusinessProfileUpdateRequest(
            "Salon X",
            "80000005-6",
            "Addr",
            "021",
            "a@b.com",
            null,
            "INDIVIDUAL",
            "96020",
            "Peluquería",
            null,
            null,
            null,
            null,
            "Peluquería Lucía",
            null);

    var response = service.update(5L, req, true);

    assertThat(profile.getSifenFantasyName()).isEqualTo("Peluquería Lucía");
    assertThat(response.sifenFantasyName()).isEqualTo("Peluquería Lucía");
  }

  @Test
  void update_blankSifenFantasyName_clearsIt() {
    profile.setSifenFantasyName("Antiguo");
    var req =
        new BusinessProfileUpdateRequest(
            "Salon X",
            "80000005-6",
            "Addr",
            "021",
            "a@b.com",
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            "  ",
            null);

    service.update(5L, req, true);

    assertThat(profile.getSifenFantasyName()).isNull();
  }

  private static BusinessProfileUpdateRequest request(
      String name, String ruc, String taxpayerType, String activityCode, String city) {
    return new BusinessProfileUpdateRequest(
        name,
        ruc,
        "Addr",
        "021",
        "a@b.com",
        null,
        taxpayerType,
        activityCode,
        "Peluquería",
        "11",
        "Central",
        city,
        "San Lorenzo",
        null,
        null);
  }

  private void withFiscalData() {
    profile.setRuc("80000005-6");
    profile.setTaxpayerType(com.cursorpoc.backend.domain.enums.SifenTaxpayerType.LEGAL_ENTITY);
    profile.setEconomicActivityCode("96021");
    profile.setEconomicActivityDescription("Peluquería");
    profile.setSifenDepartmentCode("11");
    profile.setSifenDepartmentName("Central");
    profile.setSifenCityCode("101");
    profile.setSifenCityName("San Lorenzo");
  }

  @Test
  void update_tenantAdmin_savesNonFiscalDataWhenFiscalDataIsUnchanged() {
    withFiscalData();
    var req = request("Salon Nuevo", "80000005-6", "LEGAL_ENTITY", "96021", "101");

    service.update(5L, req, false);

    assertThat(profile.getBusinessName()).isEqualTo("Salon Nuevo");
    assertThat(profile.getAddress()).isEqualTo("Addr");
    assertThat(profile.getRuc()).isEqualTo("80000005-6");
    assertThat(profile.getEconomicActivityCode()).isEqualTo("96021");
  }

  @Test
  void update_tenantAdmin_cannotChangeAnyFiscalField_andNothingIsSaved() {
    withFiscalData();
    for (var changed :
        java.util.List.of(
            request("Otro nombre", "80000010-7", "LEGAL_ENTITY", "96021", "101"),
            request("Otro nombre", "80000005-6", "INDIVIDUAL", "96021", "101"),
            request("Otro nombre", "80000005-6", "LEGAL_ENTITY", "96022", "101"),
            request("Otro nombre", "80000005-6", "LEGAL_ENTITY", "96021", "102"),
            request("Otro nombre", null, "LEGAL_ENTITY", "96021", "101"))) {
      assertThatThrownBy(() -> service.update(5L, changed, false))
          .isInstanceOfSatisfying(
              ResponseStatusException.class,
              e -> {
                assertThat(e.getStatusCode().value()).isEqualTo(403);
                assertThat(e.getReason()).isEqualTo("BUSINESS_FISCAL_DATA_LOCKED");
              });
    }
    assertThat(profile.getBusinessName()).isEqualTo("Salon");
    assertThat(profile.getRuc()).isEqualTo("80000005-6");
  }

  @Test
  void update_platformAdmin_changesFiscalData() {
    withFiscalData();
    var req = request("Salon Nuevo", "80000010-7", "INDIVIDUAL", "96022", "102");

    service.update(5L, req, true);

    assertThat(profile.getRuc()).isEqualTo("80000010-7");
    assertThat(profile.getTaxpayerType())
        .isEqualTo(com.cursorpoc.backend.domain.enums.SifenTaxpayerType.INDIVIDUAL);
    assertThat(profile.getEconomicActivityCode()).isEqualTo("96022");
    assertThat(profile.getSifenCityCode()).isEqualTo("102");
  }

  @Test
  void update_tenantAdmin_blankFiscalFieldsCountAsUnchangedWhenTheyWereEmpty() {
    // A salon whose fiscal data was never loaded can still save its non-fiscal data.
    var req =
        new BusinessProfileUpdateRequest(
            "Salon Nuevo",
            "  ",
            "Addr",
            "021",
            "a@b.com",
            null,
            "",
            " ",
            null,
            null,
            null,
            null,
            null,
            null,
            null);

    service.update(5L, req, false);

    assertThat(profile.getBusinessName()).isEqualTo("Salon Nuevo");
    assertThat(profile.getRuc()).isNull();
  }

  @Test
  void isRucReadyForInvoicing_falseWhenMissing() {
    profile.setRuc(null);
    assertThat(service.isRucReadyForInvoicing(5L)).isFalse();
  }

  @Test
  void isRucReadyForInvoicing_trueWhenValid() {
    profile.setRuc("80000005-6");
    assertThat(service.isRucReadyForInvoicing(5L)).isTrue();
  }

  /**
   * A tenant with no profile row yet (a freshly-provisioned tenant, before its admin ever visits
   * Settings) simply isn't RUC-ready — this must NOT lazily create a default profile as a side
   * effect. DashboardService calls this method twice within one read-only transaction (once
   * directly, once in its no-active-fiscal-stamp branch); a lazy-create here previously caused a
   * {@code NonUniqueObjectException} on the second call, since the first call's unflushed insert
   * isn't visible to a fresh lookup in the same persistence context — breaking the Dashboard for
   * every newly-created tenant's very first login.
   */
  @Test
  void isRucReadyForInvoicing_falseAndNoSideEffectWhenProfileDoesNotExist() {
    assertThat(service.isRucReadyForInvoicing(99L)).isFalse();
    verify(businessProfileRepository, never()).save(any());
  }

  @Test
  void updateFiscalData_replacesOnlyTheFiscalFieldsAndValidatesThem() {
    profile.setBusinessName("Salon");
    profile.setAddress("Mi direccion");

    var saved =
        service.updateFiscalData(
            5L,
            new TenantFiscalDataRequest(
                " 80000005-6 ",
                "LEGAL_ENTITY",
                "96020",
                "Peluqueria",
                "12",
                "CENTRAL",
                "5044",
                "FERNANDO DE LA MORA",
                "motivo"));

    assertThat(saved.ruc()).isEqualTo("80000005-6");
    assertThat(saved.taxpayerType()).isEqualTo("LEGAL_ENTITY");
    assertThat(saved.sifenCityName()).isEqualTo("FERNANDO DE LA MORA");
    assertThat(profile.getAddress()).isEqualTo("Mi direccion");
    assertThat(profile.getBusinessName()).isEqualTo("Salon");
  }

  @Test
  void updateFiscalData_rejectsInvalidRucAndTaxpayerType() {
    assertThatThrownBy(
            () ->
                service.updateFiscalData(
                    5L,
                    new TenantFiscalDataRequest(
                        "bad", null, null, null, null, null, null, null, null)))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_RUC_FORMAT"));
    assertThatThrownBy(
            () ->
                service.updateFiscalData(
                    5L,
                    new TenantFiscalDataRequest(
                        "80000005-6", "NOPE", null, null, null, null, null, null, null)))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_TAXPAYER_TYPE"));
  }

  @Test
  void updateFiscalData_blankValuesClearTheField() {
    profile.setRuc("80000005-6");
    var saved =
        service.updateFiscalData(
            5L, new TenantFiscalDataRequest("  ", null, "", "", "", "", "", "", null));
    assertThat(saved.ruc()).isNull();
    assertThat(profile.getRuc()).isNull();
  }
}
