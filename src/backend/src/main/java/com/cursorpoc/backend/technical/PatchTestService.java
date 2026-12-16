package com.cursorpoc.backend.technical;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientAllergyProfile;
import com.cursorpoc.backend.domain.ClientPatchTest;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.TechnicalSettings;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.ClientAllergyProfileRepository;
import com.cursorpoc.backend.repository.ClientPatchTestRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.TechnicalSettingsRepository;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-06: allergies and patch tests (health data, RT-08). Allergies are one profile per client;
 * patch tests are append-only (a mistake is marked with a reason, never deleted). The generic
 * «CLIENTE OCASIONAL» has no alerts. The alert states are computed here, in one place, for the
 * client screens, the ficha and the calendar (in batch).
 */
@Service
public class PatchTestService {

  public static final Set<String> ALLERGENS =
      Set.of("PPD", "AMMONIA", "LATEX", "ACRYLIC", "FRAGRANCE", "OTHER");
  public static final Set<String> RESULTS =
      Set.of(ClientPatchTest.NEGATIVE, ClientPatchTest.POSITIVE, ClientPatchTest.PENDING);
  public static final int DEFAULT_VALIDITY_MONTHS = 6;
  public static final int MAX_VALIDITY_MONTHS = 60;

  /** Status of the client's patch tests as of today. */
  public enum PatchStatus {
    NONE,
    PENDING,
    VALID,
    EXPIRED,
    POSITIVE
  }

  public record AllergyView(
      List<String> allergens,
      String notes,
      LocalDate surveyedOn,
      Instant updatedAt,
      boolean registered) {}

  public record AllergyUpdate(List<String> allergens, String notes, LocalDate surveyedOn) {}

  public record PatchTestItem(
      long id,
      LocalDate performedOn,
      String product,
      String result,
      String notes,
      String createdByName,
      Instant createdAt,
      boolean voided,
      String voidReason) {}

  public record PatchTestRequest(
      LocalDate performedOn, String product, String result, String notes) {}

  /** What the screens need to draw the three banners (HU-FTE-06 criterio 5). */
  public record Alerts(
      boolean allergy, PatchStatus patchStatus, int validityMonths, LocalDate lastTestOn) {}

  public record SettingsView(
      int validityMonths, boolean blockOnPositive, List<ServiceItem> services) {}

  public record ServiceItem(long id, String name, boolean requiresPatchTest) {}

  public record SettingsUpdate(
      Integer validityMonths, Boolean blockOnPositive, List<Long> requiredServiceIds) {}

  private final ClientRepository clients;
  private final ClientAllergyProfileRepository allergies;
  private final ClientPatchTestRepository tests;
  private final TechnicalSettingsRepository settings;
  private final SalonServiceRepository services;
  private final AppUserRepository users;
  private final FemmeTimeProperties time;
  private final TechnicalRecordAccess access;

  public PatchTestService(
      ClientRepository clients,
      ClientAllergyProfileRepository allergies,
      ClientPatchTestRepository tests,
      TechnicalSettingsRepository settings,
      SalonServiceRepository services,
      AppUserRepository users,
      FemmeTimeProperties time,
      TechnicalRecordAccess access) {
    this.clients = clients;
    this.allergies = allergies;
    this.tests = tests;
    this.settings = settings;
    this.services = services;
    this.users = users;
    this.time = time;
    this.access = access;
  }

  // ── allergies ───────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public AllergyView allergies(long tenantId, long clientId) {
    requireClient(tenantId, clientId);
    return allergies
        .findById(clientId)
        .filter(p -> p.getTenantId() == tenantId)
        .map(PatchTestService::toView)
        .orElse(new AllergyView(List.of(), null, null, null, false));
  }

  @Transactional
  public AllergyView putAllergies(
      long tenantId, long clientId, Long userId, AllergyUpdate request) {
    Client client = requireEditableClient(tenantId, clientId);
    List<String> codes = new ArrayList<>();
    if (request != null && request.allergens() != null) {
      for (String c : new LinkedHashSet<>(request.allergens())) {
        if (c == null || !ALLERGENS.contains(c)) {
          throw bad("ALLERGY_INVALID");
        }
        codes.add(c);
      }
    }
    String notes = clean(request == null ? null : request.notes());
    if (notes != null && notes.length() > 500) {
      throw bad("ALLERGY_NOTES_TOO_LONG");
    }
    LocalDate surveyed = request == null ? null : request.surveyedOn();
    LocalDate today = LocalDate.now(time.zoneId());
    if (surveyed != null && surveyed.isAfter(today)) {
      throw bad("ALLERGY_DATE_IN_FUTURE");
    }
    ClientAllergyProfile profile =
        allergies
            .findById(clientId)
            .filter(p -> p.getTenantId() == tenantId)
            .orElseGet(() -> new ClientAllergyProfile(tenantId, client.getId()));
    // Clearing everything keeps the row (the survey date still tells when it was asked).
    profile.update(String.join(",", codes), notes, surveyed == null ? today : surveyed, userId);
    return toView(allergies.save(profile));
  }

  private static AllergyView toView(ClientAllergyProfile p) {
    List<String> codes =
        p.getAllergens().isBlank() ? List.of() : List.of(p.getAllergens().split(","));
    return new AllergyView(
        codes, p.getNotes(), p.getSurveyedOn(), p.getUpdatedAt(), !codes.isEmpty() || hasText(p));
  }

  private static boolean hasText(ClientAllergyProfile p) {
    return p.getNotes() != null && !p.getNotes().isBlank();
  }

  // ── patch tests ─────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public List<PatchTestItem> patchTests(long tenantId, long clientId) {
    requireClient(tenantId, clientId);
    List<ClientPatchTest> rows =
        tests.findByTenantIdAndClientIdOrderByPerformedOnDescIdDesc(tenantId, clientId);
    Map<Long, String> names = new HashMap<>();
    List<PatchTestItem> out = new ArrayList<>();
    for (ClientPatchTest t : rows) {
      out.add(toItem(t, names));
    }
    return out;
  }

  @Transactional
  public PatchTestItem addPatchTest(
      long tenantId, long clientId, Long userId, PatchTestRequest request) {
    requireEditableClient(tenantId, clientId);
    if (request == null || request.performedOn() == null) {
      throw bad("PATCH_TEST_DATE_REQUIRED");
    }
    if (request.performedOn().isAfter(LocalDate.now(time.zoneId()))) {
      throw bad("PATCH_TEST_DATE_IN_FUTURE");
    }
    String product = clean(request.product());
    if (product == null) {
      throw bad("PATCH_TEST_PRODUCT_REQUIRED");
    }
    if (product.length() > 120) {
      throw bad("PATCH_TEST_PRODUCT_TOO_LONG");
    }
    if (request.result() == null || !RESULTS.contains(request.result())) {
      throw bad("PATCH_TEST_RESULT_INVALID");
    }
    String notes = clean(request.notes());
    if (notes != null && notes.length() > 500) {
      throw bad("PATCH_TEST_NOTES_TOO_LONG");
    }
    ClientPatchTest saved =
        tests.save(
            new ClientPatchTest(
                tenantId,
                clientId,
                request.performedOn(),
                product,
                request.result(),
                notes,
                userId));
    return toItem(saved, new HashMap<>());
  }

  /** «Cargado por error»: the row stays, with its reason; it stops counting. */
  @Transactional
  public PatchTestItem markAsMistake(
      long tenantId, long clientId, long testId, Long userId, String reason) {
    requireEditableClient(tenantId, clientId);
    ClientPatchTest t =
        tests
            .findByIdAndTenantIdAndClientId(testId, tenantId, clientId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "PATCH_TEST_NOT_FOUND"));
    if (t.isVoided()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "PATCH_TEST_ALREADY_VOIDED");
    }
    String r = clean(reason);
    if (r == null) {
      throw bad("PATCH_TEST_VOID_REASON_REQUIRED");
    }
    if (r.length() > 300) {
      throw bad("PATCH_TEST_VOID_REASON_TOO_LONG");
    }
    t.markAsMistake(r, userId);
    return toItem(tests.save(t), new HashMap<>());
  }

  private PatchTestItem toItem(ClientPatchTest t, Map<Long, String> names) {
    String by =
        t.getCreatedByUserId() == null
            ? null
            : names.computeIfAbsent(t.getCreatedByUserId(), this::userName);
    return new PatchTestItem(
        t.getId(),
        t.getPerformedOn(),
        t.getProduct(),
        t.getResult(),
        t.getNotes(),
        by,
        t.getCreatedAt(),
        t.isVoided(),
        t.getVoidReason());
  }

  private String userName(Long userId) {
    return users
        .findById(userId)
        .map(
            u ->
                u.getFullName() != null && !u.getFullName().isBlank()
                    ? u.getFullName()
                    : u.getEmail())
        .orElse("—");
  }

  // ── alerts ──────────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public Alerts alerts(long tenantId, long clientId) {
    Client client = requireClient(tenantId, clientId);
    int months = validityMonths(tenantId);
    if (client.isGeneric()) {
      return new Alerts(false, PatchStatus.NONE, months, null);
    }
    boolean allergy =
        allergies
            .findById(clientId)
            .filter(p -> p.getTenantId() == tenantId)
            .map(p -> !p.getAllergens().isBlank() || hasText(p))
            .orElse(false);
    List<ClientPatchTest> rows =
        tests.findByTenantIdAndClientIdInAndVoidedAtIsNull(tenantId, List.of(clientId));
    return new Alerts(allergy, statusOf(rows, months), months, lastConclusiveDate(rows));
  }

  /** The alert type of a client for a turno whose service needs a test or not. */
  public record AlertTypes(String whenTestRequired, String otherwise) {}

  /**
   * The alert TYPE of each client for the calendar (HU-FTE-06 criterio 7), in three queries for the
   * whole range, whatever the number of turnos. Priority: POSITIVE, then NO_VALID_TEST, then
   * ALLERGY. Clients with nothing to show are absent from the map; the generic client never has
   * any.
   */
  @Transactional(readOnly = true)
  public Map<Long, AlertTypes> alertTypes(long tenantId, Collection<Long> clientIds) {
    Map<Long, AlertTypes> out = new HashMap<>();
    if (clientIds.isEmpty()) {
      return out;
    }
    int months = validityMonths(tenantId);
    Set<Long> generic = new LinkedHashSet<>();
    for (Client c : clients.findAllById(clientIds)) {
      if (c.isGeneric()) {
        generic.add(c.getId());
      }
    }
    Map<Long, ClientAllergyProfile> profiles = new HashMap<>();
    for (ClientAllergyProfile p : allergies.findByTenantIdAndClientIdIn(tenantId, clientIds)) {
      profiles.put(p.getClientId(), p);
    }
    Map<Long, List<ClientPatchTest>> byClient = new HashMap<>();
    for (ClientPatchTest t :
        tests.findByTenantIdAndClientIdInAndVoidedAtIsNull(tenantId, clientIds)) {
      byClient.computeIfAbsent(t.getClientId(), k -> new ArrayList<>()).add(t);
    }
    for (Long id : new LinkedHashSet<>(clientIds)) {
      if (generic.contains(id)) {
        continue;
      }
      PatchStatus status = statusOf(byClient.getOrDefault(id, List.of()), months);
      ClientAllergyProfile p = profiles.get(id);
      boolean allergy = p != null && (!p.getAllergens().isBlank() || hasText(p));
      String otherwise = allergy ? "ALLERGY" : null;
      String required =
          status == PatchStatus.POSITIVE
              ? "POSITIVE"
              : status != PatchStatus.VALID ? "NO_VALID_TEST" : otherwise;
      if (required != null || otherwise != null) {
        out.put(id, new AlertTypes(required, otherwise));
      }
    }
    return out;
  }

  private PatchStatus statusOf(List<ClientPatchTest> rows, int months) {
    if (rows.isEmpty()) {
      return PatchStatus.NONE;
    }
    ClientPatchTest latest = null;
    for (ClientPatchTest t : rows) {
      if (ClientPatchTest.PENDING.equals(t.getResult())) {
        continue;
      }
      if (latest == null
          || t.getPerformedOn().isAfter(latest.getPerformedOn())
          || (t.getPerformedOn().equals(latest.getPerformedOn()) && t.getId() > latest.getId())) {
        latest = t;
      }
    }
    if (latest == null) {
      return PatchStatus.PENDING;
    }
    if (ClientPatchTest.POSITIVE.equals(latest.getResult())) {
      return PatchStatus.POSITIVE;
    }
    boolean valid =
        !latest.getPerformedOn().plusMonths(months).isBefore(LocalDate.now(time.zoneId()));
    return valid ? PatchStatus.VALID : PatchStatus.EXPIRED;
  }

  private static LocalDate lastConclusiveDate(List<ClientPatchTest> rows) {
    LocalDate last = null;
    for (ClientPatchTest t : rows) {
      if (!ClientPatchTest.PENDING.equals(t.getResult())
          && (last == null || t.getPerformedOn().isAfter(last))) {
        last = t.getPerformedOn();
      }
    }
    return last;
  }

  /**
   * HU-FTE-06 criterio 6: with the salon's block on, adding to a ficha a service that needs a test
   * while the client's latest test is positive is {@code 409 PATCH_TEST_POSITIVE_BLOCKED}. A later
   * negative test lifts it. The generic client never blocks.
   */
  @Transactional(readOnly = true)
  public void assertNotBlocked(long tenantId, long clientId, Collection<SalonService> chosen) {
    if (chosen.stream().noneMatch(SalonService::isRequiresPatchTest)
        || !access.isEnabled(tenantId)) {
      return;
    }
    TechnicalSettings s = settings.findById(tenantId).orElse(null);
    if (s == null || !s.isBlockOnPositivePatch()) {
      return;
    }
    Client client = clients.findByIdAndTenant_Id(clientId, tenantId).orElse(null);
    if (client == null || client.isGeneric()) {
      return;
    }
    PatchStatus status =
        statusOf(
            tests.findByTenantIdAndClientIdInAndVoidedAtIsNull(tenantId, List.of(clientId)),
            validityMonths(tenantId));
    if (status == PatchStatus.POSITIVE) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "PATCH_TEST_POSITIVE_BLOCKED");
    }
  }

  // ── salon settings ──────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public SettingsView settings(long tenantId) {
    TechnicalSettings s = settings.findById(tenantId).orElse(null);
    List<ServiceItem> items =
        services.findByTenant_IdAndActiveTrueOrderByNameAsc(tenantId).stream()
            .filter(x -> x.getKind() == com.cursorpoc.backend.domain.enums.ServiceKind.SERVICE)
            .map(x -> new ServiceItem(x.getId(), x.getName(), x.isRequiresPatchTest()))
            .toList();
    return new SettingsView(
        s == null ? DEFAULT_VALIDITY_MONTHS : s.getPatchValidityMonths(),
        s != null && s.isBlockOnPositivePatch(),
        items);
  }

  @Transactional
  public SettingsView updateSettings(long tenantId, SettingsUpdate request) {
    if (request != null) {
      if (request.validityMonths() != null
          && (request.validityMonths() < 1 || request.validityMonths() > MAX_VALIDITY_MONTHS)) {
        throw bad("PATCH_VALIDITY_INVALID");
      }
      if (request.validityMonths() != null || request.blockOnPositive() != null) {
        TechnicalSettings s =
            settings.findById(tenantId).orElseGet(() -> new TechnicalSettings(tenantId));
        if (request.validityMonths() != null) {
          s.setPatchValidityMonths(request.validityMonths());
        }
        if (request.blockOnPositive() != null) {
          s.setBlockOnPositivePatch(request.blockOnPositive());
        }
        settings.save(s);
      }
      if (request.requiredServiceIds() != null) {
        Set<Long> wanted = new LinkedHashSet<>(request.requiredServiceIds());
        List<SalonService> all = services.findByTenant_IdOrderByNameAsc(tenantId);
        Set<Long> known = new LinkedHashSet<>();
        for (SalonService x : all) {
          known.add(x.getId());
        }
        if (!known.containsAll(wanted)) {
          throw bad("PATCH_SERVICE_INVALID");
        }
        for (SalonService x : all) {
          x.setRequiresPatchTest(wanted.contains(x.getId()));
        }
        services.saveAll(all);
      }
    }
    return settings(tenantId);
  }

  private int validityMonths(long tenantId) {
    return settings
        .findById(tenantId)
        .map(TechnicalSettings::getPatchValidityMonths)
        .orElse(DEFAULT_VALIDITY_MONTHS);
  }

  // ── helpers ─────────────────────────────────────────────────────────────────────────────────

  private Client requireClient(long tenantId, long clientId) {
    return clients
        .findByIdAndTenant_Id(clientId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
  }

  /** Active and not the generic client: where a record may be added. */
  private Client requireEditableClient(long tenantId, long clientId) {
    Client c = requireClient(tenantId, clientId);
    if (c.isGeneric()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_GENERIC_NO_ALERTS");
    }
    if (!c.isActive()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_INACTIVE");
    }
    return c;
  }

  private static ResponseStatusException bad(String code) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
  }

  private static String clean(String s) {
    if (s == null) {
      return null;
    }
    String t = s.trim();
    return t.isEmpty() ? null : t;
  }
}
