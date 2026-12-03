package com.cursorpoc.backend.technical;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.ServiceRecordLine;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.technical.TechnicalEntryService.PutRequest;
import com.cursorpoc.backend.technical.TechnicalEntryService.RecordView;
import com.cursorpoc.backend.technical.TechnicalTemplateService.Assignment;
import com.cursorpoc.backend.technical.TechnicalTemplateService.Update;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-01 against the real context: the template of each category, who sees and edits the record
 * of a ficha (administrator, the professional's own, a charged or voided ficha), a record that
 * survives the ficha's lines being recreated, the validation by schema and the isolation between
 * salons.
 */
@SpringBootTest
@ActiveProfiles("test")
class TechnicalEntryIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired TechnicalTemplateService templates;
  @Autowired TechnicalEntryService entries;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired ProfessionalRepository professionals;
  @Autowired ServiceRecordRepository records;
  @Autowired ClientRepository clients;
  @Autowired TransactionTemplate tx;

  private Tenant tenant;
  private Tenant other;
  private ServiceCategory color;
  private ServiceCategory cut;
  private SalonService tinte;
  private SalonService corte;
  private Professional ana;
  private Professional bea;
  private FemmeUserPrincipal admin;
  private FemmeUserPrincipal anaLogin;
  private FemmeUserPrincipal beaLogin;
  private FemmeUserPrincipal otherAdmin;
  private Client client;

  @BeforeEach
  void setUp() {
    Tier tier = new Tier();
    tier.setName("tech-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier, "Salón Uno");
    other = newTenant(tier, "Salón Dos");
    color = category(tenant, "Coloración", ServiceKind.SERVICE);
    cut = category(tenant, "Corte", ServiceKind.SERVICE);
    tinte = service(tenant, color, "Tinte");
    corte = service(tenant, cut, "Corte");
    ana = professional(tenant, "Ana");
    bea = professional(tenant, "Bea");
    admin = new FemmeUserPrincipal(100L, tenant.getId(), "admin@uno.test", UserRole.ADMIN, null);
    anaLogin =
        new FemmeUserPrincipal(
            101L, tenant.getId(), "ana@uno.test", UserRole.PROFESSIONAL, ana.getId());
    beaLogin =
        new FemmeUserPrincipal(
            102L, tenant.getId(), "bea@uno.test", UserRole.PROFESSIONAL, bea.getId());
    otherAdmin =
        new FemmeUserPrincipal(200L, other.getId(), "admin@dos.test", UserRole.ADMIN, null);
    client = new Client();
    client.setTenant(tenant);
    client.setFullName("CLIENTA " + SEQ.incrementAndGet());
    client.setActive(true);
    client.setVisitCount(0);
    client = clients.save(client);
    templates.update(
        tenant.getId(), new Update(List.of(new Assignment(color.getId(), "COLOR")), null));
  }

  private Tenant newTenant(Tier tier, String name) {
    Tenant t = new Tenant();
    t.setName(name + " " + SEQ.incrementAndGet());
    t.setTier(tier);
    return tenants.save(t);
  }

  private ServiceCategory category(Tenant t, String name, ServiceKind kind) {
    ServiceCategory c = new ServiceCategory();
    c.setTenant(t);
    c.setName(name + " " + SEQ.incrementAndGet());
    c.setActive(true);
    c.setKind(kind);
    return categories.save(c);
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

  private Professional professional(Tenant t, String name) {
    Professional p = new Professional();
    p.setTenant(t);
    p.setFullName(name);
    p.setActive(true);
    return professionals.save(p);
  }

  /** A ficha with one line per (service, professional) given. */
  private ServiceRecord ficha(
      ServiceRecordStatus status, Instant createdAt, Object... serviceAndProfessional) {
    return tx.execute(
        s -> {
          ServiceRecord r = new ServiceRecord();
          r.setTenant(tenant);
          r.setClient(client);
          r.setStatus(status);
          r.setTotalAmount(BigDecimal.ZERO);
          r.setCreatedAt(createdAt);
          for (int i = 0; i < serviceAndProfessional.length; i += 2) {
            ServiceRecordLine l = new ServiceRecordLine();
            l.setServiceRecord(r);
            l.setSalonService((SalonService) serviceAndProfessional[i]);
            l.setProfessional((Professional) serviceAndProfessional[i + 1]);
            l.setDescription("línea");
            l.setUnitPrice(new BigDecimal("100000"));
            l.setQuantity(1);
            r.getLines().add(l);
          }
          return records.saveAndFlush(r);
        });
  }

  private ServiceRecord openToday(Object... lines) {
    return ficha(ServiceRecordStatus.OPEN, Instant.now(), lines);
  }

  private PutRequest put(SalonService s, Professional p, Map<String, Object> values) {
    return new PutRequest(s.getId(), p.getId(), values, null, null);
  }

  /** A correction of a charged ficha, which needs its reason. */
  private PutRequest correct(SalonService s, Professional p, Map<String, Object> values) {
    return new PutRequest(s.getId(), p.getId(), values, "Cargado después", null);
  }

  private void assertRejected(Runnable call, HttpStatus status, String code) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode().value()).isEqualTo(status.value());
              assertThat(e.getReason()).isEqualTo(code);
            });
  }

  // ── Templates of the categories (criterios 1, 2 y 8) ───────────────────────────────────────

  @Test
  void theCatalogListsTheCategoriesOfServicesWithTheirTemplateAndASuggestion() {
    ServiceCategory fresh = category(tenant, "Tratamiento de color", ServiceKind.SERVICE);
    category(tenant, "Productos", ServiceKind.PRODUCT);

    var view = templates.view(tenant.getId());

    assertThat(view.categories())
        .extracting(c -> c.id())
        .contains(color.getId(), cut.getId(), fresh.getId());
    assertThat(view.categories())
        .noneMatch(c -> c.name().startsWith("Productos")); // products have none
    assertThat(view.availableTemplates()).containsExactly("COLOR", "LIBRE");
    var assigned =
        view.categories().stream().filter(c -> c.id() == color.getId()).findFirst().orElseThrow();
    assertThat(assigned.template()).isEqualTo("COLOR");
    assertThat(assigned.suggestion()).isNull(); // already assigned: nothing to propose
    var unassigned =
        view.categories().stream().filter(c -> c.id() == fresh.getId()).findFirst().orElseThrow();
    assertThat(unassigned.template()).isNull();
    assertThat(unassigned.suggestion()).isEqualTo("COLOR"); // proposed from its name
    var plain =
        view.categories().stream().filter(c -> c.id() == cut.getId()).findFirst().orElseThrow();
    assertThat(plain.suggestion()).isNull();
  }

  @Test
  void aTemplateIsAssignedChangedAndCleared() {
    templates.update(
        tenant.getId(), new Update(List.of(new Assignment(cut.getId(), "libre")), null));
    assertThat(categories.findById(cut.getId()).orElseThrow().getTechnicalTemplate())
        .isEqualTo("LIBRE");

    templates.update(tenant.getId(), new Update(List.of(new Assignment(cut.getId(), null)), null));
    assertThat(categories.findById(cut.getId()).orElseThrow().getTechnicalTemplate()).isNull();
  }

  @Test
  void aTemplateNotAvailableOrUnknown_aProductCategory_andAnotherSalonsCategoryAreRefused() {
    ServiceCategory products = category(tenant, "Productos", ServiceKind.PRODUCT);
    ServiceCategory theirs = category(other, "Suya", ServiceKind.SERVICE);

    assertRejected(
        () ->
            templates.update(
                tenant.getId(), new Update(List.of(new Assignment(cut.getId(), "BARBERIA")), null)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_TEMPLATE_NOT_AVAILABLE");
    assertRejected(
        () ->
            templates.update(
                tenant.getId(), new Update(List.of(new Assignment(cut.getId(), "NOPE")), null)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_TEMPLATE_INVALID");
    assertRejected(
        () ->
            templates.update(
                tenant.getId(),
                new Update(List.of(new Assignment(products.getId(), "LIBRE")), null)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_TEMPLATE_CATEGORY_KIND");
    assertRejected(
        () ->
            templates.update(
                tenant.getId(), new Update(List.of(new Assignment(theirs.getId(), "LIBRE")), null)),
        HttpStatus.NOT_FOUND,
        "CATEGORY_NOT_FOUND");
    assertThat(categories.findById(theirs.getId()).orElseThrow().getTechnicalTemplate()).isNull();
  }

  @Test
  void theWarnBeforeChargeSwitchIsOffByDefaultAndPerSalon() {
    assertThat(templates.view(tenant.getId()).warnBeforeCharge()).isFalse();

    templates.update(tenant.getId(), new Update(null, true));
    assertThat(templates.view(tenant.getId()).warnBeforeCharge()).isTrue();
    assertThat(templates.view(other.getId()).warnBeforeCharge()).isFalse();

    templates.update(tenant.getId(), new Update(List.of(), false));
    assertThat(templates.view(tenant.getId()).warnBeforeCharge()).isFalse();
  }

  // ── What a ficha asks for (criterio 3) ─────────────────────────────────────────────────────

  @Test
  void aSlotAppearsOnlyForServicesWhoseCategoryHasATemplate_andNeverForALineWithoutProfessional() {
    ServiceRecord r = openToday(tinte, ana, corte, ana, tinte, null);

    RecordView view = entries.view(tenant.getId(), r.getId(), admin);

    assertThat(view.slots()).hasSize(1);
    var slot = view.slots().get(0);
    assertThat(slot.serviceName()).isEqualTo("Tinte");
    assertThat(slot.professionalName()).isEqualTo("Ana");
    assertThat(slot.template()).isEqualTo("COLOR");
    assertThat(slot.entryId()).isNull(); // not filled in yet
    assertThat(view.entries()).isEmpty();
    assertThat(view.serviceRecordStatus()).isEqualTo("OPEN");
    assertThat(view.correctionRequired()).isFalse();
  }

  @Test
  void twoLinesOfTheSameServiceAndProfessionalShareOneRecord() {
    ServiceRecord r = openToday(tinte, ana, tinte, ana);
    assertThat(entries.view(tenant.getId(), r.getId(), admin).slots()).hasSize(1);
  }

  @Test
  void theSameServiceWithTwoProfessionalsAsksForTwoRecords() {
    ServiceRecord r = openToday(tinte, ana, tinte, bea);
    entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));
    entries.put(tenant.getId(), r.getId(), admin, put(tinte, bea, Map.of("technique", "Puntas")));

    RecordView view = entries.view(tenant.getId(), r.getId(), admin);

    assertThat(view.slots()).hasSize(2);
    assertThat(view.entries())
        .extracting(e -> e.values().get("technique"))
        .containsExactlyInAnyOrder("Raíz", "Puntas");
  }

  // ── Saving (criterios 4, 9 y 10) ───────────────────────────────────────────────────────────

  @Test
  void savingTwiceKeepsOneRecordPerKey_updatedInPlace() {
    ServiceRecord r = openToday(tinte, ana);
    var first =
        entries.put(
            tenant.getId(),
            r.getId(),
            admin,
            put(tinte, ana, Map.of("technique", "Balayage", "rating", 3)));
    var second =
        entries.put(
            tenant.getId(),
            r.getId(),
            admin,
            put(tinte, ana, Map.of("technique", "Balayage + tóner", "rating", 5)));

    assertThat(second.entry().id()).isEqualTo(first.entry().id());
    RecordView view = entries.view(tenant.getId(), r.getId(), admin);
    assertThat(view.entries()).hasSize(1);
    assertThat(view.entries().get(0).values())
        .containsEntry("technique", "Balayage + tóner")
        .containsEntry("rating", 5);
    assertThat(view.entries().get(0).template()).isEqualTo("COLOR");
    assertThat(view.entries().get(0).schemaVersion()).isEqualTo(TechnicalEntrySchema.VERSION);
    assertThat(view.slots().get(0).entryId()).isEqualTo(first.entry().id());
  }

  @Test
  void theValuesAreValidatedBySchema_andTheFieldComesBack() {
    ServiceRecord r = openToday(tinte, ana);

    assertThatThrownBy(
            () ->
                entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("rating", 9))))
        .isInstanceOfSatisfying(
            TechnicalEntryInvalidException.class,
            e -> assertThat(e.getField()).isEqualTo("rating"));
    assertThatThrownBy(
            () ->
                entries.put(
                    tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("price", 100000))))
        .isInstanceOfSatisfying(
            TechnicalEntryInvalidException.class, e -> assertThat(e.getField()).isEqualTo("price"));
    assertThat(entries.view(tenant.getId(), r.getId(), admin).entries())
        .isEmpty(); // nothing was kept
  }

  @Test
  void aServiceThatIsNotOnTheFicha_orWhoseCategoryHasNoTemplate_isRefused() {
    ServiceRecord r = openToday(tinte, ana, corte, ana);

    assertRejected(
        () -> entries.put(tenant.getId(), r.getId(), admin, put(tinte, bea, Map.of())),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_ENTRY_SERVICE_NOT_IN_RECORD");
    assertRejected(
        () -> entries.put(tenant.getId(), r.getId(), admin, put(corte, ana, Map.of())),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_TEMPLATE_NOT_ASSIGNED");
    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                r.getId(),
                admin,
                new PutRequest(null, ana.getId(), Map.of(), null, null)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_ENTRY_TARGET_REQUIRED");
  }

  // ── The ficha's lines change, the record stays (criterio 4) ────────────────────────────────

  @Test
  void recreatingTheLinesDoesNotDeleteTheRecord_aRecordWithoutServiceIsShownApartAndCanBeDeleted() {
    ServiceRecord r = openToday(tinte, ana);
    var saved =
        entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));

    // The ficha's lines are replaced (as editing the ficha does): the service is gone.
    tx.executeWithoutResult(
        s -> {
          ServiceRecord reloaded = records.findById(r.getId()).orElseThrow();
          reloaded.getLines().clear();
          ServiceRecordLine l = new ServiceRecordLine();
          l.setServiceRecord(reloaded);
          l.setSalonService(corte);
          l.setProfessional(ana);
          l.setDescription("línea");
          l.setUnitPrice(new BigDecimal("100000"));
          l.setQuantity(1);
          reloaded.getLines().add(l);
          records.saveAndFlush(reloaded);
        });

    RecordView view = entries.view(tenant.getId(), r.getId(), admin);
    assertThat(view.slots()).isEmpty();
    assertThat(view.entries()).isEmpty();
    assertThat(view.orphans()).hasSize(1);
    assertThat(view.orphans().get(0).id()).isEqualTo(saved.entry().id());
    assertThat(view.orphans().get(0).serviceName()).isEqualTo("Tinte");
    assertThat(view.orphans().get(0).professionalName()).isEqualTo("Ana");

    entries.delete(tenant.getId(), r.getId(), saved.entry().id(), admin, null);
    assertThat(entries.view(tenant.getId(), r.getId(), admin).orphans()).isEmpty();
  }

  @Test
  void aRecordComesBackWhenTheServiceIsAddedToTheFichaAgain() {
    ServiceRecord r = openToday(tinte, ana);
    entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));
    tx.executeWithoutResult(
        s -> {
          ServiceRecord reloaded = records.findById(r.getId()).orElseThrow();
          reloaded.getLines().clear();
          records.saveAndFlush(reloaded);
        });
    assertThat(entries.view(tenant.getId(), r.getId(), admin).orphans()).hasSize(1);

    tx.executeWithoutResult(
        s -> {
          ServiceRecord reloaded = records.findById(r.getId()).orElseThrow();
          ServiceRecordLine l = new ServiceRecordLine();
          l.setServiceRecord(reloaded);
          l.setSalonService(tinte);
          l.setProfessional(ana);
          l.setDescription("línea");
          l.setUnitPrice(new BigDecimal("100000"));
          l.setQuantity(1);
          reloaded.getLines().add(l);
          records.saveAndFlush(reloaded);
        });

    RecordView view = entries.view(tenant.getId(), r.getId(), admin);
    assertThat(view.orphans()).isEmpty();
    assertThat(view.entries()).hasSize(1);
  }

  // ── The professional (criterio 5) ──────────────────────────────────────────────────────────

  @Test
  void aProfessionalEditsHerOwnRecordOnAnOpenFichaOfToday_butNotAnotherProfessionals() {
    ServiceRecord r = openToday(tinte, ana, tinte, bea);

    entries.put(tenant.getId(), r.getId(), anaLogin, put(tinte, ana, Map.of("technique", "Mía")));
    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                r.getId(),
                anaLogin,
                put(tinte, bea, Map.of("technique", "De Bea"))),
        HttpStatus.FORBIDDEN,
        "TECHNICAL_ENTRY_NOT_OWN");

    RecordView seenByAna = entries.view(tenant.getId(), r.getId(), anaLogin);
    assertThat(seenByAna.slots())
        .extracting(s -> s.professionalName() + ":" + s.editable())
        .containsExactlyInAnyOrder("Ana:true", "Bea:false");
    assertThat(seenByAna.correctionRequired()).isFalse(); // only the administrator corrects
  }

  @Test
  void aProfessionalCannotDeleteAnotherProfessionalsRecord_butCanDeleteHerOwn() {
    ServiceRecord r = openToday(tinte, ana, tinte, bea);
    var mine =
        entries.put(
            tenant.getId(), r.getId(), anaLogin, put(tinte, ana, Map.of("technique", "Mía")));
    var theirs =
        entries.put(
            tenant.getId(), r.getId(), beaLogin, put(tinte, bea, Map.of("technique", "De Bea")));

    assertRejected(
        () -> entries.delete(tenant.getId(), r.getId(), theirs.entry().id(), anaLogin, null),
        HttpStatus.FORBIDDEN,
        "TECHNICAL_ENTRY_NOT_OWN");
    entries.delete(tenant.getId(), r.getId(), mine.entry().id(), anaLogin, null);
    assertThat(entries.view(tenant.getId(), r.getId(), admin).entries()).hasSize(1);
  }

  @Test
  void aProfessionalDoesNotSeeAFichaOfAnotherDay_butTheAdministratorDoes() {
    ServiceRecord old =
        ficha(ServiceRecordStatus.OPEN, Instant.now().minus(Duration.ofDays(3)), tinte, ana);

    assertRejected(
        () -> entries.view(tenant.getId(), old.getId(), anaLogin),
        HttpStatus.NOT_FOUND,
        "SERVICE_RECORD_NOT_FOUND");
    assertRejected(
        () -> entries.put(tenant.getId(), old.getId(), anaLogin, put(tinte, ana, Map.of())),
        HttpStatus.NOT_FOUND,
        "SERVICE_RECORD_NOT_FOUND");
    assertThat(entries.view(tenant.getId(), old.getId(), admin).slots()).hasSize(1);
  }

  // ── Charged and voided fichas (criterios 6 y 7) ────────────────────────────────────────────

  @Test
  void aChargedFichaIsReadOnlyForTheProfessional_whoStillSeesIt() {
    ServiceRecord r = openToday(tinte, ana);
    entries.put(tenant.getId(), r.getId(), anaLogin, put(tinte, ana, Map.of("technique", "Raíz")));
    close(r, ServiceRecordStatus.CLOSED);

    RecordView view = entries.view(tenant.getId(), r.getId(), anaLogin);
    assertThat(view.serviceRecordStatus()).isEqualTo("CLOSED");
    assertThat(view.entries()).hasSize(1);
    assertThat(view.slots().get(0).editable()).isFalse();
    assertThat(view.entries().get(0).editable()).isFalse();
    assertRejected(
        () ->
            entries.put(
                tenant.getId(), r.getId(), anaLogin, put(tinte, ana, Map.of("technique", "Otra"))),
        HttpStatus.CONFLICT,
        "SERVICE_RECORD_NOT_OPEN");
    assertRejected(
        () -> entries.delete(tenant.getId(), r.getId(), view.entries().get(0).id(), anaLogin, null),
        HttpStatus.CONFLICT,
        "SERVICE_RECORD_NOT_OPEN");
  }

  @Test
  void theAdministratorCorrectsAChargedFichaOnlyWithAReason_whichComesBackToBeAudited() {
    ServiceRecord r = openToday(tinte, ana);
    entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));
    close(r, ServiceRecordStatus.CLOSED);
    assertThat(entries.view(tenant.getId(), r.getId(), admin).correctionRequired()).isTrue();

    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                r.getId(),
                admin,
                put(tinte, ana, Map.of("technique", "Corregida"))),
        HttpStatus.BAD_REQUEST,
        "CORRECTION_REASON_REQUIRED");
    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                r.getId(),
                admin,
                new PutRequest(tinte.getId(), ana.getId(), Map.of(), "x".repeat(501), null)),
        HttpStatus.BAD_REQUEST,
        "CORRECTION_REASON_TOO_LONG");

    var saved =
        entries.put(
            tenant.getId(),
            r.getId(),
            admin,
            new PutRequest(
                tinte.getId(),
                ana.getId(),
                Map.of("technique", "Corregida"),
                "  Error de tipeo  ",
                null));

    assertThat(saved.corrected()).isTrue();
    assertThat(saved.reason()).isEqualTo("Error de tipeo");
    assertThat(entries.view(tenant.getId(), r.getId(), admin).entries().get(0).values())
        .containsEntry("technique", "Corregida");
  }

  @Test
  void anOpenFichaNeedsNoReason_andIsNotReportedAsACorrection() {
    ServiceRecord r = openToday(tinte, ana);
    var saved =
        entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));
    assertThat(saved.corrected()).isFalse();
    assertThat(saved.reason()).isNull();
  }

  @Test
  void aVoidedFichaKeepsItsRecordsReadOnlyForEveryone() {
    ServiceRecord r = openToday(tinte, ana);
    var saved =
        entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));
    close(r, ServiceRecordStatus.VOIDED);

    RecordView view = entries.view(tenant.getId(), r.getId(), admin);
    assertThat(view.entries()).hasSize(1); // kept
    assertThat(view.slots().get(0).editable()).isFalse();
    assertThat(view.correctionRequired()).isFalse();
    for (FemmeUserPrincipal who : new FemmeUserPrincipal[] {admin, anaLogin}) {
      assertRejected(
          () ->
              entries.put(
                  tenant.getId(), r.getId(), who, put(tinte, ana, Map.of("technique", "Otra"))),
          HttpStatus.CONFLICT,
          "SERVICE_RECORD_VOIDED");
      assertRejected(
          () -> entries.delete(tenant.getId(), r.getId(), saved.entry().id(), who, "motivo"),
          HttpStatus.CONFLICT,
          "SERVICE_RECORD_VOIDED");
    }
  }

  // ── Isolation (criterio 11) ────────────────────────────────────────────────────────────────

  @Test
  void anotherSalonSeesNothing_everyCallIsA404() {
    ServiceRecord r = openToday(tinte, ana);
    var saved =
        entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, Map.of("technique", "Raíz")));

    assertRejected(
        () -> entries.view(other.getId(), r.getId(), otherAdmin),
        HttpStatus.NOT_FOUND,
        "SERVICE_RECORD_NOT_FOUND");
    assertRejected(
        () -> entries.put(other.getId(), r.getId(), otherAdmin, put(tinte, ana, Map.of())),
        HttpStatus.NOT_FOUND,
        "SERVICE_RECORD_NOT_FOUND");
    assertRejected(
        () -> entries.delete(other.getId(), r.getId(), saved.entry().id(), otherAdmin, null),
        HttpStatus.NOT_FOUND,
        "SERVICE_RECORD_NOT_FOUND");
    assertThat(entries.view(tenant.getId(), r.getId(), admin).entries()).hasSize(1);
  }

  @Test
  void aRecordOfAnotherFichaCannotBeDeletedThroughThisOne() {
    ServiceRecord a = openToday(tinte, ana);
    ServiceRecord b = openToday(tinte, ana);
    var ofB =
        entries.put(tenant.getId(), b.getId(), admin, put(tinte, ana, Map.of("technique", "De B")));

    assertRejected(
        () -> entries.delete(tenant.getId(), a.getId(), ofB.entry().id(), admin, null),
        HttpStatus.NOT_FOUND,
        "TECHNICAL_ENTRY_NOT_FOUND");
    assertThat(entries.view(tenant.getId(), b.getId(), admin).entries()).hasSize(1);
  }

  private void close(ServiceRecord r, ServiceRecordStatus status) {
    tx.executeWithoutResult(
        s -> {
          ServiceRecord reloaded = records.findById(r.getId()).orElseThrow();
          reloaded.setStatus(status);
          records.saveAndFlush(reloaded);
        });
  }

  // ── Formula blocks, product snapshot and the client's history (HU-FTE-02 y 03) ─────────────

  private SalonService product(Tenant t, String name, boolean active) {
    ServiceCategory cat = category(t, "Insumos", ServiceKind.PRODUCT);
    SalonService p = service(t, cat, name);
    p.setKind(ServiceKind.PRODUCT);
    p.setActive(active);
    return services.save(p);
  }

  private Map<String, Object> formula(long productId, int grams) {
    return Map.of(
        "technique",
        "Balayage",
        "blocks",
        List.of(
            Map.of(
                "zone",
                "ROOT",
                "components",
                List.of(Map.of("productId", productId, "quantity", grams, "unit", "g")))));
  }

  @SuppressWarnings("unchecked")
  private String savedName(RecordView v) {
    var blocks = (List<Map<String, Object>>) v.entries().get(0).values().get("blocks");
    return (String)
        ((List<Map<String, Object>>) blocks.get(0).get("components")).get(0).get("name");
  }

  @Test
  void aCatalogProductIsSavedWithItsNameAtThatMoment_andTheHistoryDoesNotChangeWhenItIsRenamed() {
    SalonService majirel = product(tenant, "Majirel 7.1", true);
    ServiceRecord r = openToday(tinte, ana);

    entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, formula(majirel.getId(), 30)));
    majirel.setName("Majirel 7.1 NUEVO");
    majirel.setActive(false);
    services.save(majirel);

    assertThat(savedName(entries.view(tenant.getId(), r.getId(), admin))).isEqualTo("Majirel 7.1");
    // Saving again keeps the saved name even though the product was renamed and deactivated.
    entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, formula(majirel.getId(), 40)));
    assertThat(savedName(entries.view(tenant.getId(), r.getId(), admin))).isEqualTo("Majirel 7.1");
  }

  @Test
  void aProductOfAnotherSalon_aServiceOrADeactivatedOneIsRefused() {
    SalonService foreign = product(other, "Ajeno", true);
    SalonService gone = product(tenant, "Descontinuado", false);
    ServiceRecord r = openToday(tinte, ana);

    for (long id : new long[] {foreign.getId(), tinte.getId(), gone.getId()}) {
      assertThatThrownBy(
              () -> entries.put(tenant.getId(), r.getId(), admin, put(tinte, ana, formula(id, 10))))
          .isInstanceOfSatisfying(
              TechnicalEntryInvalidException.class,
              e -> assertThat(e.getField()).isEqualTo("blocks[0].components[0].productId"));
    }
  }

  @Test
  void theHistoryListsTheClientsPastRecordsNewestFirst_withoutVoidedOrTheCurrentFicha() {
    Instant now = Instant.now();
    ServiceRecord old =
        ficha(ServiceRecordStatus.CLOSED, now.minus(Duration.ofDays(60)), tinte, ana);
    ServiceRecord last =
        ficha(ServiceRecordStatus.CLOSED, now.minus(Duration.ofDays(20)), tinte, ana);
    ServiceRecord voided =
        ficha(ServiceRecordStatus.CLOSED, now.minus(Duration.ofDays(5)), tinte, ana);
    ServiceRecord current = openToday(tinte, ana);
    for (ServiceRecord r : List.of(old, last, voided, current)) {
      entries.put(
          tenant.getId(),
          r.getId(),
          admin,
          correct(tinte, ana, Map.of("technique", "T" + r.getId())));
    }
    close(
        voided,
        ServiceRecordStatus.VOIDED); // voided afterwards: its record is kept but not offered

    var items = entries.history(tenant.getId(), client.getId(), "COLOR", null, current.getId(), 20);

    assertThat(items)
        .extracting(i -> i.serviceRecordId())
        .containsExactly(last.getId(), old.getId());
    assertThat(items.get(0).values()).containsEntry("technique", "T" + last.getId());
    assertThat(items.get(0).professionalName()).isEqualToIgnoringCase("Ana");
    assertThat(entries.history(tenant.getId(), client.getId(), "LIBRE", null, null, 20)).isEmpty();
    assertThat(entries.history(tenant.getId(), client.getId(), null, null, null, 1)).hasSize(1);
  }

  @Test
  void theHistoryMarksTheProductsThatAreNoLongerAvailable() {
    SalonService majirel = product(tenant, "Majirel", true);
    ServiceRecord past =
        ficha(ServiceRecordStatus.CLOSED, Instant.now().minus(Duration.ofDays(30)), tinte, ana);
    entries.put(
        tenant.getId(), past.getId(), admin, correct(tinte, ana, formula(majirel.getId(), 30)));
    assertThat(
            entries
                .history(tenant.getId(), client.getId(), "COLOR", null, null, 20)
                .get(0)
                .unavailableProductIds())
        .isEmpty();

    majirel.setActive(false);
    services.save(majirel);

    assertThat(
            entries
                .history(tenant.getId(), client.getId(), "COLOR", null, null, 20)
                .get(0)
                .unavailableProductIds())
        .containsExactly(majirel.getId());
  }

  @Test
  void theHistoryOfAClientOfAnotherSalonIsNotFound() {
    assertRejected(
        () -> entries.history(other.getId(), client.getId(), null, null, null, 20),
        HttpStatus.NOT_FOUND,
        "CLIENT_NOT_FOUND");
  }

  @Test
  void aBaseMustBeARecordOfTheSameClientAndTemplate_andStaysLinkedIfTheFichaChangesClient() {
    ServiceRecord past =
        ficha(ServiceRecordStatus.CLOSED, Instant.now().minus(Duration.ofDays(30)), tinte, ana);
    long baseId =
        entries
            .put(
                tenant.getId(),
                past.getId(),
                admin,
                correct(tinte, ana, Map.of("technique", "Antes")))
            .entry()
            .id();
    ServiceRecord now = openToday(tinte, ana);

    var saved =
        entries.put(
            tenant.getId(),
            now.getId(),
            admin,
            new PutRequest(tinte.getId(), ana.getId(), Map.of("technique", "Copia"), null, baseId));
    assertThat(saved.entry().basedOnEntryId()).isEqualTo(baseId);

    // The ficha changes client: the copy keeps its link and can be saved again.
    Client stranger = new Client();
    stranger.setTenant(tenant);
    stranger.setFullName("OTRA " + SEQ.incrementAndGet());
    stranger.setActive(true);
    stranger.setVisitCount(0);
    Client other2 = clients.save(stranger);
    tx.executeWithoutResult(
        s -> {
          ServiceRecord r = records.findById(now.getId()).orElseThrow();
          r.setClient(other2);
          records.saveAndFlush(r);
        });
    var again =
        entries.put(
            tenant.getId(),
            now.getId(),
            admin,
            new PutRequest(
                tinte.getId(), ana.getId(), Map.of("technique", "Copia 2"), null, baseId));
    assertThat(again.entry().basedOnEntryId()).isEqualTo(baseId);

    // …but a base of the former client cannot be chosen anew on the other client's ficha.
    ServiceRecord fresh = openToday(tinte, bea);
    tx.executeWithoutResult(
        s -> {
          ServiceRecord r = records.findById(fresh.getId()).orElseThrow();
          r.setClient(other2);
          records.saveAndFlush(r);
        });
    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                fresh.getId(),
                admin,
                new PutRequest(tinte.getId(), bea.getId(), Map.of(), null, baseId)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_ENTRY_BASE_INVALID");
  }

  @Test
  void aBaseOfAnotherTemplateIsRefused() {
    ServiceCategory libre = category(tenant, "Peinados", ServiceKind.SERVICE);
    templates.update(
        tenant.getId(), new Update(List.of(new Assignment(libre.getId(), "LIBRE")), null));
    SalonService peinado = service(tenant, libre, "Peinado");
    ServiceRecord past =
        ficha(ServiceRecordStatus.CLOSED, Instant.now().minus(Duration.ofDays(10)), peinado, ana);
    long libreId =
        entries
            .put(tenant.getId(), past.getId(), admin, correct(peinado, ana, Map.of("notes", "x")))
            .entry()
            .id();
    ServiceRecord now = openToday(tinte, ana);

    assertRejected(
        () ->
            entries.put(
                tenant.getId(),
                now.getId(),
                admin,
                new PutRequest(tinte.getId(), ana.getId(), Map.of(), null, libreId)),
        HttpStatus.BAD_REQUEST,
        "TECHNICAL_ENTRY_BASE_INVALID");
  }

  @Test
  void theViewCarriesTheFichasClient_soTheScreenCanAskForItsHistory() {
    ServiceRecord r = openToday(tinte, ana);

    assertThat(entries.view(tenant.getId(), r.getId(), admin).clientId()).isEqualTo(client.getId());
  }

  @Test
  void theHistoryPageFiltersByProfessionalAndPages() {
    Instant now = Instant.now();
    List<ServiceRecord> byAna = new java.util.ArrayList<>();
    for (int i = 0; i < 3; i++) {
      ServiceRecord r =
          ficha(ServiceRecordStatus.CLOSED, now.minus(Duration.ofDays(10L * (i + 1))), tinte, ana);
      entries.put(
          tenant.getId(), r.getId(), admin, correct(tinte, ana, Map.of("technique", "A" + i)));
      byAna.add(r);
    }
    ServiceRecord byBea =
        ficha(ServiceRecordStatus.CLOSED, now.minus(Duration.ofDays(5)), tinte, bea);
    entries.put(
        tenant.getId(), byBea.getId(), admin, correct(tinte, bea, Map.of("technique", "B")));

    var all = entries.historyPage(tenant.getId(), client.getId(), null, null, null, 0, 2);
    assertThat(all.totalElements()).isEqualTo(4);
    assertThat(all.totalPages()).isEqualTo(2);
    assertThat(all.content())
        .extracting(i -> i.serviceRecordId())
        .containsExactly(byBea.getId(), byAna.get(0).getId());
    var second = entries.historyPage(tenant.getId(), client.getId(), null, null, null, 1, 2);
    assertThat(second.content()).hasSize(2);

    var onlyAna =
        entries.historyPage(tenant.getId(), client.getId(), null, ana.getId(), null, 0, 10);
    assertThat(onlyAna.totalElements()).isEqualTo(3);
    assertThat(onlyAna.content()).allMatch(i -> i.professionalId() == ana.getId());
    assertThat(
            entries.historyPage(tenant.getId(), client.getId(), null, null, null, 9, 2).content())
        .isEmpty();
  }
}
