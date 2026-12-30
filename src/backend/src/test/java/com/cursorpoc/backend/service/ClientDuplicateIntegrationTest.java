package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.web.dto.ClientCreateResponse;
import com.cursorpoc.backend.web.dto.ClientDuplicateDtos;
import com.cursorpoc.backend.web.dto.ClientRequest;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * HU-112 against the real context: duplicate detection (HU-144: same normalized phone AND same CI /
 * RUC, the name never counts), the «No es la misma persona» dismissal, and the merge (what moves,
 * what is archived, the email choice, the guards).
 */
@SpringBootTest
@ActiveProfiles("test")
class ClientDuplicateIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired ClientDuplicateService service;
  @Autowired ClientService clientService;
  @Autowired ClientRepository clients;
  @Autowired ClientNoticeLogRepository noticeLog;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ObjectMapper json;

  private Tenant tenant;
  private Tenant other;

  @BeforeEach
  void setUp() {
    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier);
    other = newTenant(tier);
  }

  private Tenant newTenant(Tier tier) {
    Tenant t = new Tenant();
    t.setName("Salón " + SEQ.incrementAndGet() + "-" + System.nanoTime());
    t.setTier(tier);
    return tenants.save(t);
  }

  /** The CI the fichas of these tests share unless a test says otherwise. */
  private static final String CI = "4123456";

  private Client client(Tenant t, String name, String phone, String email) {
    return client(t, name, phone, email, CI);
  }

  private Client client(Tenant t, String name, String phone, String email, String ci) {
    Client c = new Client();
    c.setTenant(t);
    c.setFullName(name);
    c.setPhone(phone);
    c.setEmail(email);
    c.setIdentityDocumentNumber(ci);
    c.setActive(true);
    c.setVisitCount(0);
    return clients.save(c);
  }

  private ClientNoticeLog notice(Client c) {
    ClientNoticeLog n = new ClientNoticeLog();
    n.setTenantId(c.getTenant().getId());
    n.setClientId(c.getId());
    n.setPurpose("REMINDER");
    n.setRecipient("x@ejemplo.com");
    n.setStatus("SENT");
    n.setCreatedAt(Instant.now());
    return noticeLog.saveAndFlush(n);
  }

  @Test
  void samePhoneInAnyFormatAndSameDocumentAreOneGroup_whateverTheName() {
    Client a = client(tenant, "ANDREA DUARTE", "(0982) 402-579", "a@ejemplo.com", "4.123.456");
    Client b = client(tenant, "Andrea Duarte Rodríguez", "+595982402579", "b@ejemplo.com");
    client(tenant, "ANDREA DUARTE", "0982 402 579", null, "9999999"); // same phone, other CI
    client(tenant, "ANDREA DUARTE", "+595971890091", null); // same CI, other phone
    client(tenant, "ANDREA DUARTE", "0982 402 579", null, null); // same name and phone, no CI

    var groups = service.list(tenant.getId()).groups();

    assertThat(groups).hasSize(1);
    assertThat(groups.get(0).members())
        .extracting(m -> m.client().id())
        .containsExactlyInAnyOrder(a.getId(), b.getId());
    assertThat(groups.get(0).document()).isIn("4.123.456", "4123456");
  }

  @Test
  void aRucAndACiAreBothDocuments_andRucWrittenWithOrWithoutTheHyphenIsTheSame() {
    Client a = client(tenant, "EMPRESA SA", "0981 111 222", null, null);
    a.setRuc("80000005-6");
    clients.save(a);
    Client b = client(tenant, "Empresa S.A.", "+595981111222", null, null);
    b.setRuc("800000056");
    clients.save(b);

    assertThat(service.list(tenant.getId()).groups()).hasSize(1);
  }

  @Test
  void anotherTenantOrInactiveOrNoPhoneOrNoDocumentDoNotCount() {
    client(tenant, "MARÍA PÉREZ", "0981 111 222", null);
    client(tenant, "Maria Perez", "+595981111222", null);
    client(other, "MARIA PEREZ", "+595981111222", null);
    Client gone = client(tenant, "ANA GOMEZ", "0981 333 444", null);
    Client twin = client(tenant, "ANA GOMEZ", "+595981333444", null);
    twin.setActive(false);
    clients.save(twin);
    client(tenant, "LUIS ROJAS", null, null);
    client(tenant, "LUIS ROJAS", null, null);
    client(tenant, "SOFIA DIAZ", "0981 555 666", null, null);
    client(tenant, "SOFIA DIAZ", "+595981555666", null, null);

    var groups = service.list(tenant.getId()).groups();

    assertThat(groups).hasSize(1);
    assertThat(groups.get(0).fullName()).isIn("MARÍA PÉREZ", "Maria Perez");
    assertThat(gone.getId()).isNotNull();
    assertThat(service.list(other.getId()).groups()).isEmpty();
  }

  @Test
  void dismissingAPairRemovesItAndItNeverComesBack() {
    Client a = client(tenant, "JUAN TALAVERA", "+595971890091", null);
    Client b = client(tenant, "JUAN TALAVERA", "0971 890 091", null);
    assertThat(service.list(tenant.getId()).groups()).hasSize(1);

    service.dismiss(tenant.getId(), a.getId(), b.getId(), "admin@ejemplo.com");
    service.dismiss(tenant.getId(), b.getId(), a.getId(), "admin@ejemplo.com"); // idempotent

    assertThat(service.list(tenant.getId()).groups()).isEmpty();
  }

  @Test
  void mergeMovesTheAvisosArchivesTheOtherAndKeepsTheChosenEmail() {
    Client keep = client(tenant, "JUAN TALAVERA", "(0971) 890-091", "juan@ejemplo.com");
    Client gone = client(tenant, "JUAN TALAVERA", "+595971890091", "j.talavera@ejemplo.com");
    gone.setAddress("Av. España 123");
    gone.setNotes("Prefiere por la tarde");
    clients.save(gone);
    ClientNoticeLog n1 = notice(gone);

    ClientDuplicateService.Merged merged =
        service.merge(tenant.getId(), keep.getId(), gone.getId(), "j.talavera@ejemplo.com");

    assertThat(merged.client().id()).isEqualTo(keep.getId());
    assertThat(merged.client().email()).isEqualTo("j.talavera@ejemplo.com");
    assertThat(merged.client().address()).isEqualTo("Av. España 123"); // what only the other had
    assertThat(noticeLog.findById(n1.getId()).orElseThrow().getClientId()).isEqualTo(keep.getId());
    Client keptNow = clients.findById(keep.getId()).orElseThrow();
    assertThat(keptNow.isActive()).isTrue();
    assertThat(keptNow.getNotes())
        .contains("Prefiere por la tarde")
        .contains("Email anterior (ficha fusionada): juan@ejemplo.com");
    Client goneNow = clients.findById(gone.getId()).orElseThrow();
    assertThat(goneNow.isActive()).isFalse();
    assertThat(goneNow.getMergedIntoClientId()).isEqualTo(keep.getId());
    assertThat(goneNow.getMergedAt()).isNotNull();
    assertThat(service.list(tenant.getId()).groups()).isEmpty();
  }

  /** HU-117: the archived ficha is out of the client list and search, and cannot be reactivated. */
  @Test
  void aMergedFichaLeavesTheListAndTheSearchAndCannotBeReactivated() {
    Client keep = client(tenant, "JUAN TALAVERA", "+595971890091", "juan@ejemplo.com");
    Client gone = client(tenant, "JUAN TALAVERA", "+595971890091", "j.talavera@ejemplo.com");
    assertThat(
            clients
                .findByTenantFilteredPaged(
                    tenant.getId(), "talavera", null, null, null, PageRequest.of(0, 20))
                .getContent())
        .hasSize(2);

    service.merge(tenant.getId(), keep.getId(), gone.getId(), null);

    for (Boolean active : new Boolean[] {null, true, false}) {
      var page =
          clients.findByTenantFilteredPaged(
              tenant.getId(), "talavera", active, null, null, PageRequest.of(0, 20));
      assertThat(page.getContent()).extracting(Client::getId).doesNotContain(gone.getId());
    }
    assertThat(
            clients
                .findByTenantFilteredPaged(
                    tenant.getId(), "talavera", null, null, null, PageRequest.of(0, 20))
                .getContent())
        .extracting(Client::getId)
        .containsExactly(keep.getId());
    assertThatThrownBy(() -> clientService.activate(tenant.getId(), gone.getId()))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("CLIENT_MERGED");
    assertThat(clients.findById(gone.getId()).orElseThrow().isActive()).isFalse();
  }

  @Test
  void mergeWithoutAChosenEmailKeepsTheKeptFichasEmail() {
    Client keep = client(tenant, "JUAN TALAVERA", "+595971890091", "juan@ejemplo.com");
    Client gone = client(tenant, "JUAN TALAVERA", "+595971890091", null);

    var merged = service.merge(tenant.getId(), keep.getId(), gone.getId(), null);

    assertThat(merged.client().email()).isEqualTo("juan@ejemplo.com");
  }

  @Test
  void mergeRejectsWhatIsNotADuplicate() {
    Client a = client(tenant, "JUAN TALAVERA", "+595971890091", "a@ejemplo.com");
    Client otherPhone = client(tenant, "JUAN TALAVERA", "+595982402579", null);
    Client otherDocument = client(tenant, "JUAN TALAVERA", "+595971890091", null, "9999999");
    Client foreign = client(other, "JUAN TALAVERA", "+595971890091", null);
    // A different name does not stop a merge: the name never counts (HU-144).
    Client twin = client(tenant, "J. TALAVERA", "+595971890091", "b@ejemplo.com");

    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), a.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENT_MERGE_SAME"));
    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), otherPhone.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENTS_NOT_DUPLICATES"));
    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), otherDocument.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENTS_NOT_DUPLICATES"));
    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), foreign.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENT_NOT_FOUND"));
    assertThatThrownBy(
            () -> service.merge(tenant.getId(), a.getId(), twin.getId(), "otro@ejemplo.com"))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENT_MERGE_EMAIL_INVALID"));
  }

  @Test
  void aMergedFichaCannotBeMergedTwice() {
    Client keep = client(tenant, "JUAN TALAVERA", "+595971890091", null);
    Client gone = client(tenant, "JUAN TALAVERA", "+595971890091", null);
    service.merge(tenant.getId(), keep.getId(), gone.getId(), null);

    assertThatThrownBy(() -> service.merge(tenant.getId(), keep.getId(), gone.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENT_INACTIVE"));
  }

  @Test
  void membersCarryTheHistoryCounts() {
    client(tenant, "JUAN TALAVERA", "+595971890091", null);
    client(tenant, "JUAN TALAVERA", "+595971890091", null);

    ClientDuplicateDtos.Group g = service.list(tenant.getId()).groups().get(0);

    assertThat(g.members()).hasSize(2);
    assertThat(g.members()).allSatisfy(m -> assertThat(m.appointments()).isZero());
  }

  // ── HU-144: the alta reuses the ficha when the phone AND the CI / RUC match ───────────────────

  private static ClientRequest request(String name, String phone, String ci, String ruc) {
    return new ClientRequest(
        name,
        phone,
        null,
        ruc,
        ci,
        null,
        null,
        null,
        null,
        null,
        ruc != null ? "RUC" : (ci != null ? "CEDULA_PARAGUAYA" : null),
        null,
        null,
        null,
        null,
        null,
        null);
  }

  @Test
  void anAltaWithTheSamePhoneAndDocumentReusesTheFicha_withoutTouchingIt() {
    Client existing = client(tenant, "ANDREA DUARTE", "(0982) 402-579", "andrea@ejemplo.com");
    long before = clients.count();

    var result =
        clientService.createOrReuse(
            tenant.getId(), request("Andrea Duarte Rodríguez", "0982 402 579", "4.123.456", null));

    assertThat(result.existing()).isTrue();
    assertThat(result.client().id()).isEqualTo(existing.getId());
    assertThat(clients.count()).isEqualTo(before);
    Client after = clients.findById(existing.getId()).orElseThrow();
    assertThat(after.getFullName()).isEqualTo("ANDREA DUARTE");
    assertThat(after.getEmail()).isEqualTo("andrea@ejemplo.com");
  }

  @Test
  void anAltaWithJustOneOfTheTwoMatchingCreatesANewFicha() {
    client(tenant, "ANDREA DUARTE", "(0982) 402-579", null);

    var otherCi =
        clientService.createOrReuse(
            tenant.getId(), request("ANDREA DUARTE", "0982 402 579", "9999999", null));
    var otherPhone =
        clientService.createOrReuse(
            tenant.getId(), request("ANDREA DUARTE", "0971 890 091", "4123456", null));
    var noDocument =
        clientService.createOrReuse(
            tenant.getId(), request("ANDREA DUARTE", "0982 402 579", null, null));
    var noPhone =
        clientService.createOrReuse(
            tenant.getId(), request("ANDREA DUARTE", null, "4123456", null));

    for (var r : new ClientService.CreateResult[] {otherCi, otherPhone, noDocument, noPhone}) {
      assertThat(r.existing()).isFalse();
    }
    assertThat(clients.findByTenant_Id(tenant.getId())).hasSize(5);
  }

  @Test
  void anAltaDoesNotReuseAnInactiveFicha_aFichaOfAnotherSalon_orAMergedOne() {
    Client inactive = client(tenant, "ANA GOMEZ", "0981 333 444", null);
    inactive.setActive(false);
    clients.save(inactive);
    client(other, "ANA GOMEZ", "0981 333 444", null);

    var result =
        clientService.createOrReuse(
            tenant.getId(), request("Ana Gómez", "0981 333 444", "4123456", null));

    assertThat(result.existing()).isFalse();
    assertThat(result.client().id()).isNotEqualTo(inactive.getId());
  }

  @Test
  void aRucAltaMatchesAFichaWhoseRucWasTypedWithoutTheHyphen() {
    Client existing = client(tenant, "EMPRESA SA", "0981 111 222", null, null);
    existing.setRuc("800000056");
    clients.save(existing);

    var result =
        clientService.createOrReuse(
            tenant.getId(), request("Empresa", "+595981111222", null, "80000005-6"));

    assertThat(result.existing()).isTrue();
    assertThat(result.client().id()).isEqualTo(existing.getId());
  }

  @Test
  void anAltaWithARucWhoseCheckDigitIsWrongIsRefusedEvenIfItWouldReuseAFicha() {
    Client existing = client(tenant, "EMPRESA SA", "0981 111 222", null, null);
    existing.setRuc("80000005-6");
    clients.save(existing);

    org.assertj.core.api.Assertions.assertThatThrownBy(
            () ->
                clientService.createOrReuse(
                    tenant.getId(), request("Empresa", "0981 111 222", null, "80000005-7")))
        .hasMessageContaining("INVALID_RUC_CHECK_DIGIT");
  }

  @Test
  void theAltaAnswerIsTheFichaFlatPlusExisting() throws Exception {
    Client existing = client(tenant, "ANDREA DUARTE", "(0982) 402-579", null);

    var reused =
        clientService.createOrReuse(
            tenant.getId(), request("Andrea", "0982 402 579", "4123456", null));
    JsonNode node =
        json.readTree(
            json.writeValueAsString(new ClientCreateResponse(reused.client(), reused.existing())));

    assertThat(node.get("existing").asBoolean()).isTrue();
    assertThat(node.get("id").asLong()).isEqualTo(existing.getId());
    assertThat(node.get("fullName").asText()).isEqualTo("ANDREA DUARTE");
    assertThat(node.has("client")).isFalse(); // unwrapped: the same shape the screens already read
  }
}
