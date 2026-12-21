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
import com.cursorpoc.backend.web.dto.ClientDuplicateDtos;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-112 against the real context: duplicate detection (same normalized name AND phone), the «No es
 * la misma persona» dismissal, and the merge (what moves, what is archived, the email choice, the
 * guards).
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

  private Client client(Tenant t, String name, String phone, String email) {
    Client c = new Client();
    c.setTenant(t);
    c.setFullName(name);
    c.setPhone(phone);
    c.setEmail(email);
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
  void sameNameAndSamePhoneInAnyFormatAreOneGroup() {
    Client a = client(tenant, "JUAN TALAVERA", "(0971) 890-091", "a@ejemplo.com");
    Client b = client(tenant, "Juan  Talavera", "+595971890091", "b@ejemplo.com");
    client(tenant, "JUAN TALAVERA", "+595982402579", null); // other phone: not a duplicate

    var groups = service.list(tenant.getId()).groups();

    assertThat(groups).hasSize(1);
    assertThat(groups.get(0).members())
        .extracting(m -> m.client().id())
        .containsExactlyInAnyOrder(a.getId(), b.getId());
  }

  @Test
  void accentsDoNotHideADuplicateButAnotherTenantOrInactiveOrNoPhoneDo() {
    client(tenant, "MARÍA PÉREZ", "0981 111 222", null);
    client(tenant, "Maria Perez", "+595981111222", null);
    client(other, "MARIA PEREZ", "+595981111222", null);
    Client gone = client(tenant, "ANA GOMEZ", "0981 333 444", null);
    Client twin = client(tenant, "ANA GOMEZ", "+595981333444", null);
    twin.setActive(false);
    clients.save(twin);
    client(tenant, "LUIS ROJAS", null, null);
    client(tenant, "LUIS ROJAS", null, null);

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
    gone.setRuc("80000005-6");
    gone.setNotes("Prefiere por la tarde");
    clients.save(gone);
    ClientNoticeLog n1 = notice(gone);

    ClientDuplicateService.Merged merged =
        service.merge(tenant.getId(), keep.getId(), gone.getId(), "j.talavera@ejemplo.com");

    assertThat(merged.client().id()).isEqualTo(keep.getId());
    assertThat(merged.client().email()).isEqualTo("j.talavera@ejemplo.com");
    assertThat(merged.client().ruc()).isEqualTo("80000005-6");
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
    Client otherName = client(tenant, "PEDRO TALAVERA", "+595971890091", null);
    Client foreign = client(other, "JUAN TALAVERA", "+595971890091", null);
    Client twin = client(tenant, "JUAN TALAVERA", "+595971890091", "b@ejemplo.com");

    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), a.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENT_MERGE_SAME"));
    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), otherPhone.getId(), null))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("CLIENTS_NOT_DUPLICATES"));
    assertThatThrownBy(() -> service.merge(tenant.getId(), a.getId(), otherName.getId(), null))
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
}
