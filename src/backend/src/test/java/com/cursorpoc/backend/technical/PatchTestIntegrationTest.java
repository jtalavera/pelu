package com.cursorpoc.backend.technical;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.ClientAllergyProfileRepository;
import com.cursorpoc.backend.repository.ClientPatchTestRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TechnicalSettingsRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.service.FeatureFlagService;
import com.cursorpoc.backend.technical.PatchTestService.AllergyUpdate;
import com.cursorpoc.backend.technical.PatchTestService.PatchStatus;
import com.cursorpoc.backend.technical.PatchTestService.PatchTestRequest;
import com.cursorpoc.backend.technical.PatchTestService.SettingsUpdate;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-06 (B4a) against the real context: the allergy profile, the append-only patch tests and
 * their validity, the three alert states, the optional block with a positive test, the batch alert
 * type for the calendar, the generic client without alerts and the isolation between salons.
 */
@SpringBootTest
@ActiveProfiles("test")
class PatchTestIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired ClientRepository clients;
  @Autowired ClientAllergyProfileRepository allergies;
  @Autowired ClientPatchTestRepository tests;
  @Autowired TechnicalSettingsRepository settings;
  @Autowired SalonServiceRepository services;
  @Autowired AppUserRepository users;
  @Autowired FemmeTimeProperties time;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ServiceCategoryRepository categories;

  private final FeatureFlagService flags = mock(FeatureFlagService.class);
  private PatchTestService service;
  private Tenant tenant;
  private Tenant other;
  private Client client;
  private SalonService tinte;
  private SalonService corte;

  @BeforeEach
  void setUp() {
    when(flags.isEnabled(eq("TECHNICAL_RECORD"), anyLong())).thenReturn(true);
    service =
        new PatchTestService(
            clients,
            allergies,
            tests,
            settings,
            services,
            users,
            time,
            new TechnicalRecordAccess(flags));
    Tier tier = new Tier();
    tier.setName("patch-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = tenant(tier, "Salón Uno");
    other = tenant(tier, "Salón Dos");
    ServiceCategory cat = new ServiceCategory();
    cat.setTenant(tenant);
    cat.setName("Color " + SEQ.incrementAndGet());
    cat.setActive(true);
    cat.setKind(ServiceKind.SERVICE);
    cat = categories.save(cat);
    tinte = service(tenant, cat, "Tinte");
    corte = service(tenant, cat, "Corte");
    client = client(tenant, "CLIENTA " + SEQ.incrementAndGet(), false);
  }

  private Tenant tenant(Tier tier, String name) {
    Tenant t = new Tenant();
    t.setName(name + " " + SEQ.incrementAndGet());
    t.setTier(tier);
    return tenants.save(t);
  }

  private SalonService service(Tenant t, ServiceCategory c, String name) {
    SalonService s = new SalonService();
    s.setTenant(t);
    s.setCategory(c);
    s.setName(name);
    s.setPriceMinor(new BigDecimal("100000"));
    s.setDurationMinutes(30);
    s.setActive(true);
    return services.save(s);
  }

  private Client client(Tenant t, String name, boolean generic) {
    Client c = new Client();
    c.setTenant(t);
    c.setFullName(name);
    c.setActive(true);
    c.setGeneric(generic);
    c.setVisitCount(0);
    return clients.save(c);
  }

  private LocalDate today() {
    return LocalDate.now(time.zoneId());
  }

  private void test(Client c, LocalDate on, String result) {
    service.addPatchTest(
        tenant.getId(), c.getId(), null, new PatchTestRequest(on, "Tinte rubio", result, null));
  }

  private void assertCode(Runnable call, int status, String code) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode().value()).isEqualTo(status);
              assertThat(e.getReason()).isEqualTo(code);
            });
  }

  @Test
  void allergies_areSavedWithTheQuickListNotesAndTheSurveyDate() {
    var empty = service.allergies(tenant.getId(), client.getId());
    assertThat(empty.registered()).isFalse();

    var saved =
        service.putAllergies(
            tenant.getId(),
            client.getId(),
            null,
            new AllergyUpdate(List.of("PPD", "LATEX", "PPD"), "Reacciona al amoníaco", null));

    assertThat(saved.allergens()).containsExactly("PPD", "LATEX");
    assertThat(saved.notes()).isEqualTo("Reacciona al amoníaco");
    assertThat(saved.surveyedOn()).isEqualTo(today());
    assertThat(saved.registered()).isTrue();
    assertThat(service.alerts(tenant.getId(), client.getId()).allergy()).isTrue();
  }

  @Test
  void allergies_rejectUnknownCodesLongNotesAndFutureDates() {
    assertCode(
        () ->
            service.putAllergies(
                tenant.getId(), client.getId(), null, new AllergyUpdate(List.of("XX"), null, null)),
        400,
        "ALLERGY_INVALID");
    assertCode(
        () ->
            service.putAllergies(
                tenant.getId(),
                client.getId(),
                null,
                new AllergyUpdate(List.of(), "x".repeat(501), null)),
        400,
        "ALLERGY_NOTES_TOO_LONG");
    assertCode(
        () ->
            service.putAllergies(
                tenant.getId(),
                client.getId(),
                null,
                new AllergyUpdate(List.of(), null, today().plusDays(1))),
        400,
        "ALLERGY_DATE_IN_FUTURE");
  }

  @Test
  void clearingTheAllergiesRemovesTheAlert() {
    service.putAllergies(
        tenant.getId(), client.getId(), null, new AllergyUpdate(List.of("PPD"), null, null));
    service.putAllergies(
        tenant.getId(), client.getId(), null, new AllergyUpdate(List.of(), null, null));

    assertThat(service.alerts(tenant.getId(), client.getId()).allergy()).isFalse();
  }

  @Test
  void patchTests_validateTheirFields() {
    var ok = today();
    assertCode(
        () ->
            service.addPatchTest(
                tenant.getId(),
                client.getId(),
                null,
                new PatchTestRequest(null, "P", "NEGATIVE", null)),
        400,
        "PATCH_TEST_DATE_REQUIRED");
    assertCode(
        () ->
            service.addPatchTest(
                tenant.getId(),
                client.getId(),
                null,
                new PatchTestRequest(ok.plusDays(1), "P", "NEGATIVE", null)),
        400,
        "PATCH_TEST_DATE_IN_FUTURE");
    assertCode(
        () ->
            service.addPatchTest(
                tenant.getId(),
                client.getId(),
                null,
                new PatchTestRequest(ok, " ", "NEGATIVE", null)),
        400,
        "PATCH_TEST_PRODUCT_REQUIRED");
    assertCode(
        () ->
            service.addPatchTest(
                tenant.getId(), client.getId(), null, new PatchTestRequest(ok, "P", "MAYBE", null)),
        400,
        "PATCH_TEST_RESULT_INVALID");
  }

  @Test
  void theStatusFollowsTheLatestConclusiveTestAndTheValidity() {
    long t = tenant.getId();
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.NONE);

    test(client, today(), "PENDING");
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.PENDING);

    test(client, today().minusMonths(2), "NEGATIVE");
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.VALID);

    // Validity is configurable: with 1 month, a 2-month-old negative is no longer valid.
    service.updateSettings(t, new SettingsUpdate(1, null, null));
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.EXPIRED);
    service.updateSettings(t, new SettingsUpdate(6, null, null));

    test(client, today().minusDays(1), "POSITIVE");
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.POSITIVE);

    // A later negative lifts the positive.
    test(client, today(), "NEGATIVE");
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.VALID);
  }

  @Test
  void aTestMarkedAsMistakeStaysInTheListButStopsCounting() {
    long t = tenant.getId();
    test(client, today(), "POSITIVE");
    long id = service.patchTests(t, client.getId()).get(0).id();

    assertCode(
        () -> service.markAsMistake(t, client.getId(), id, null, " "),
        400,
        "PATCH_TEST_VOID_REASON_REQUIRED");
    var voided =
        service.markAsMistake(t, client.getId(), id, null, "Cargado a la clienta equivocada");

    assertThat(voided.voided()).isTrue();
    assertThat(voided.voidReason()).isEqualTo("Cargado a la clienta equivocada");
    assertThat(service.patchTests(t, client.getId())).hasSize(1);
    assertThat(service.alerts(t, client.getId()).patchStatus()).isEqualTo(PatchStatus.NONE);
    assertCode(
        () -> service.markAsMistake(t, client.getId(), id, null, "otra vez"),
        409,
        "PATCH_TEST_ALREADY_VOIDED");
  }

  @Test
  void aTestOfAnotherSalonIsNotFound_andSoIsItsClient() {
    test(client, today(), "NEGATIVE");
    long id = service.patchTests(tenant.getId(), client.getId()).get(0).id();

    assertCode(() -> service.patchTests(other.getId(), client.getId()), 404, "CLIENT_NOT_FOUND");
    assertCode(() -> service.alerts(other.getId(), client.getId()), 404, "CLIENT_NOT_FOUND");
    Client foreign = client(other, "AJENA " + SEQ.incrementAndGet(), false);
    assertCode(
        () -> service.markAsMistake(other.getId(), foreign.getId(), id, null, "x"),
        404,
        "PATCH_TEST_NOT_FOUND");
  }

  @Test
  void theGenericClientHasNoAlertsAndCannotRegisterAny() {
    Client generic = client(tenant, "CLIENTE OCASIONAL " + SEQ.incrementAndGet(), true);

    var alerts = service.alerts(tenant.getId(), generic.getId());
    assertThat(alerts.allergy()).isFalse();
    assertThat(alerts.patchStatus()).isEqualTo(PatchStatus.NONE);
    assertCode(
        () ->
            service.putAllergies(
                tenant.getId(),
                generic.getId(),
                null,
                new AllergyUpdate(List.of("PPD"), null, null)),
        409,
        "CLIENT_GENERIC_NO_ALERTS");
    assertThat(service.alertTypes(tenant.getId(), List.of(generic.getId()))).isEmpty();
  }

  @Test
  void aServiceCanBeMarkedAsRequiringATest_andTheSettingsAreValidated() {
    long t = tenant.getId();
    var updated = service.updateSettings(t, new SettingsUpdate(null, true, List.of(tinte.getId())));

    assertThat(updated.blockOnPositive()).isTrue();
    assertThat(updated.validityMonths()).isEqualTo(6);
    assertThat(updated.services())
        .filteredOn(s -> s.requiresPatchTest())
        .extracting(s -> s.id())
        .containsExactly(tinte.getId());
    assertCode(
        () -> service.updateSettings(t, new SettingsUpdate(0, null, null)),
        400,
        "PATCH_VALIDITY_INVALID");
    assertCode(
        () -> service.updateSettings(t, new SettingsUpdate(61, null, null)),
        400,
        "PATCH_VALIDITY_INVALID");
    assertCode(
        () -> service.updateSettings(t, new SettingsUpdate(null, null, List.of(999_999_999L))),
        400,
        "PATCH_SERVICE_INVALID");
  }

  @Test
  void withTheBlockOn_aPositiveTestRefusesTheServicesThatNeedATest_untilANegativeOne() {
    long t = tenant.getId();
    service.updateSettings(t, new SettingsUpdate(null, true, List.of(tinte.getId())));
    SalonService required = services.findById(tinte.getId()).orElseThrow();
    SalonService free = services.findById(corte.getId()).orElseThrow();
    test(client, today().minusDays(1), "POSITIVE");

    assertCode(
        () -> service.assertNotBlocked(t, client.getId(), List.of(required)),
        409,
        "PATCH_TEST_POSITIVE_BLOCKED");
    service.assertNotBlocked(t, client.getId(), List.of(free)); // a service without the rule passes

    test(client, today(), "NEGATIVE");
    service.assertNotBlocked(t, client.getId(), List.of(required));
  }

  @Test
  void withTheBlockOff_aPositiveTestOnlyWarns() {
    long t = tenant.getId();
    service.updateSettings(t, new SettingsUpdate(null, false, List.of(tinte.getId())));
    test(client, today(), "POSITIVE");

    service.assertNotBlocked(
        t, client.getId(), List.of(services.findById(tinte.getId()).orElseThrow()));
  }

  @Test
  void theCalendarTypeIsComputedInBatch_withThePriorityPositiveThenNoValidTestThenAllergy() {
    long t = tenant.getId();
    Client positive = client(tenant, "POS " + SEQ.incrementAndGet(), false);
    Client noTest = client(tenant, "SIN " + SEQ.incrementAndGet(), false);
    Client allergic = client(tenant, "ALE " + SEQ.incrementAndGet(), false);
    Client clean = client(tenant, "OK " + SEQ.incrementAndGet(), false);
    test(positive, today(), "POSITIVE");
    test(clean, today(), "NEGATIVE");
    service.putAllergies(
        t, allergic.getId(), null, new AllergyUpdate(List.of("AMMONIA"), null, null));
    service.putAllergies(t, positive.getId(), null, new AllergyUpdate(List.of("PPD"), null, null));

    Map<Long, PatchTestService.AlertTypes> types =
        service.alertTypes(
            t, List.of(positive.getId(), noTest.getId(), allergic.getId(), clean.getId()));

    assertThat(types.get(positive.getId()).whenTestRequired()).isEqualTo("POSITIVE");
    assertThat(types.get(positive.getId()).otherwise()).isEqualTo("ALLERGY");
    assertThat(types.get(noTest.getId()).whenTestRequired()).isEqualTo("NO_VALID_TEST");
    assertThat(types.get(noTest.getId()).otherwise()).isNull();
    assertThat(types.get(allergic.getId()).whenTestRequired()).isEqualTo("NO_VALID_TEST");
    assertThat(types.get(allergic.getId()).otherwise()).isEqualTo("ALLERGY");
    assertThat(types).doesNotContainKey(clean.getId());
  }

  @Test
  void anInactiveClientKeepsItsHistoryButNothingCanBeAdded() {
    test(client, today(), "NEGATIVE");
    client.setActive(false);
    clients.save(client);

    assertThat(service.patchTests(tenant.getId(), client.getId())).hasSize(1);
    assertCode(
        () ->
            service.addPatchTest(
                tenant.getId(),
                client.getId(),
                null,
                new PatchTestRequest(today(), "P", "NEGATIVE", null)),
        409,
        "CLIENT_INACTIVE");
  }
}
