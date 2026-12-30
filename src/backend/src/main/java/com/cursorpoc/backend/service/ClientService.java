package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientBirthday;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.enums.ClientAcquisitionChannel;
import com.cursorpoc.backend.domain.enums.ClientIdentityDocumentType;
import com.cursorpoc.backend.domain.enums.ClientTaxpayerType;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.util.ClientIdentity;
import com.cursorpoc.backend.util.ParaguayRucValidator;
import com.cursorpoc.backend.util.PhoneNumberNormalizer;
import com.cursorpoc.backend.web.dto.ClientRequest;
import com.cursorpoc.backend.web.dto.ClientResponse;
import com.cursorpoc.backend.web.dto.PageResponse;
import com.cursorpoc.backend.whatsapp.WhatsAppConsentService;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ClientService {

  private static final Logger log = LoggerFactory.getLogger(ClientService.class);

  private final ClientRepository clientRepository;
  private final WhatsAppConsentService whatsAppConsent;
  private final TenantRepository tenantRepository;
  private final FemmeTimeProperties timeProperties;
  private final ServiceRecordRepository serviceRecordRepository;

  static final int ACQUISITION_CHANNEL_OTHER_MAX = 100;
  static final String GENERIC_CLIENT_NAME = "CLIENTE OCASIONAL";

  public ClientService(
      ClientRepository clientRepository,
      TenantRepository tenantRepository,
      FemmeTimeProperties timeProperties,
      ServiceRecordRepository serviceRecordRepository,
      WhatsAppConsentService whatsAppConsent) {
    this.whatsAppConsent = whatsAppConsent;
    this.timeProperties = timeProperties;
    this.serviceRecordRepository = serviceRecordRepository;
    this.clientRepository = clientRepository;
    this.tenantRepository = tenantRepository;
  }

  public List<ClientResponse> search(
      long tenantId, String q, Boolean active, Boolean withRuc, Boolean isNew) {
    return withVisits(
        tenantId,
        clientRepository
            .findByTenantFilteredPaged(
                tenantId, normalizeQuery(q), active, withRuc, newSince(isNew), Pageable.unpaged())
            .getContent());
  }

  @Transactional(readOnly = true)
  public PageResponse<ClientResponse> searchPaged(
      long tenantId, String q, Boolean active, Boolean withRuc, Boolean isNew, int page, int size) {
    PageRequest pageable = PageRequest.of(page, Math.max(1, Math.min(size, 200)));
    Page<Client> result =
        clientRepository.findByTenantFilteredPaged(
            tenantId, normalizeQuery(q), active, withRuc, newSince(isNew), pageable);
    List<ClientResponse> content = withVisits(tenantId, result.getContent());
    return new PageResponse<>(
        content,
        result.getNumber(),
        result.getSize(),
        result.getTotalElements(),
        result.getTotalPages());
  }

  /**
   * HU-68 AC12: the professional's view of the client list — id, name and active flag only, and the
   * query matches the name alone (never phone, email or RUC).
   */
  public static List<ClientResponse> nameOnlyForProfessional(List<ClientResponse> rows, String q) {
    String needle = normalizeQuery(q);
    String lowered = needle == null ? null : needle.toLowerCase(Locale.ROOT);
    return rows.stream()
        .filter(r -> lowered == null || r.fullName().toLowerCase(Locale.ROOT).contains(lowered))
        .map(
            r ->
                new ClientResponse(
                    r.id(),
                    r.fullName(),
                    null,
                    null,
                    null,
                    r.active(),
                    0,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null))
        .toList();
  }

  /** "Nuevos este mes": registered since the 1st of the current month (business zone). */
  private Instant newSince(Boolean isNew) {
    if (!Boolean.TRUE.equals(isNew)) return null;
    var zone = timeProperties.zoneId();
    return LocalDate.now(zone).withDayOfMonth(1).atStartOfDay(zone).toInstant();
  }

  private static String normalizeQuery(String q) {
    return (q != null && !q.isBlank()) ? q.trim() : null;
  }

  /** What {@link #createOrReuse} did: the ficha, and whether it was already there. */
  public record CreateResult(ClientResponse client, boolean existing) {}

  /**
   * HU-144: the alta of a client. When an active ficha of the salon already has the same phone AND
   * the same CI / RUC, no ficha is created: that one is returned untouched. Anything else (only one
   * of the two matches, or one is missing) creates a new ficha, exactly as {@link #create}.
   */
  @Transactional
  public CreateResult createOrReuse(long tenantId, ClientRequest request) {
    ClientIdentityDocumentType type = parseDocumentType(request.identityDocumentType());
    String[] rucAndDocument =
        applyDocumentTypeInvariant(
            type, blankToNull(request.ruc()), blankToNull(request.identityDocumentNumber()));
    if (isRucFormatCheckApplicable(type)
        && rucAndDocument[0] != null
        && !ParaguayRucValidator.isValid(rucAndDocument[0])) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_FORMAT");
    }
    if (isRucFormatCheckApplicable(type)
        && ParaguayRucValidator.hasWrongCheckDigit(rucAndDocument[0])) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_CHECK_DIGIT");
    }
    String document = rucAndDocument[0] != null ? rucAndDocument[0] : rucAndDocument[1];
    Optional<Client> match = findActiveMatch(tenantId, blankToNull(request.phone()), document);
    if (match.isPresent()) {
      Client existing = match.get();
      log.info("CLIENT create reused existing tenantId={} clientId={}", tenantId, existing.getId());
      return new CreateResult(toResponse(existing, visits(tenantId, existing)), true);
    }
    return new CreateResult(create(tenantId, request), false);
  }

  /**
   * HU-144: the active, non-generic ficha of the salon with this phone and this CI / RUC, if any.
   * Fichas archived by a merge are inactive, so they are never found.
   */
  public Optional<Client> findActiveMatch(long tenantId, String phone, String document) {
    return findActiveMatch(tenantId, phone, document, c -> true);
  }

  /** Same, among the fichas that also pass {@code extra} (e.g. the email proof of a booking). */
  public Optional<Client> findActiveMatch(
      long tenantId, String phone, String document, Predicate<Client> extra) {
    Optional<String> wanted = ClientIdentity.key(phone, document);
    Optional<String> e164 = PhoneNumberNormalizer.normalize(phone);
    if (wanted.isEmpty() || e164.isEmpty()) return Optional.empty();
    String digits = e164.get().replaceAll("\\D", "");
    String tail = digits.length() <= 7 ? digits : digits.substring(digits.length() - 7);
    return clientRepository.findActiveByPhoneTail(tenantId, tail).stream()
        .filter(c -> ClientIdentity.key(c).equals(wanted))
        .filter(extra)
        .min(Comparator.comparing(Client::getId));
  }

  @Transactional
  public ClientResponse create(long tenantId, ClientRequest request) {
    String fullName = request.fullName().trim().toUpperCase(Locale.ROOT);
    String phone = blankToNull(request.phone());
    String email = blankToNull(request.email());
    ClientIdentityDocumentType type = parseDocumentType(request.identityDocumentType());
    String[] rucAndDocument =
        applyDocumentTypeInvariant(
            type, blankToNull(request.ruc()), blankToNull(request.identityDocumentNumber()));
    String ruc = rucAndDocument[0];
    String identityDocumentNumber = rucAndDocument[1];

    if (isRucFormatCheckApplicable(type) && ruc != null && !ParaguayRucValidator.isValid(ruc)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_FORMAT");
    }
    if (isRucFormatCheckApplicable(type) && ParaguayRucValidator.hasWrongCheckDigit(ruc)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_CHECK_DIGIT");
    }

    ClientAcquisitionChannel channel = parseAcquisitionChannel(request.acquisitionChannel());
    validateBirthday(request);
    String channelOther = acquisitionChannelOther(channel, request.acquisitionChannelOther());

    Tenant tenant =
        tenantRepository
            .findById(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND"));

    Client client = new Client();
    client.setTenant(tenant);
    client.setFullName(fullName);
    client.setPhone(phone);
    client.setEmail(email);
    client.setRuc(ruc);
    client.setActive(true);
    client.setVisitCount(0);
    client.setIdentityDocumentNumber(identityDocumentNumber);
    client.setIdentityDocumentType(type);
    client.setTaxpayerType(parseTaxpayerType(request.taxpayerType()));
    client.setBusinessName(businessName(request.businessName()));
    client.setAddress(blankToNull(request.address()));
    client.setDepartmentCode(blankToNull(request.departmentCode()));
    client.setDepartmentName(blankToNull(request.departmentName()));
    client.setCityCode(blankToNull(request.cityCode()));
    client.setCityName(blankToNull(request.cityName()));
    applyProfileExtras(client, request, channel, channelOther);
    clientRepository.save(client);
    return toResponse(client, visits(tenantId, client));
  }

  public ClientResponse getById(long tenantId, long clientId) {
    Client client =
        clientRepository
            .findByIdAndTenant_Id(clientId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
    return toResponse(client, visits(tenantId, client));
  }

  @Transactional
  public ClientResponse update(long tenantId, long clientId, ClientRequest request) {
    Client client =
        clientRepository
            .findByIdAndTenant_Id(clientId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));

    String fullName = request.fullName().trim().toUpperCase(Locale.ROOT);
    String phone = blankToNull(request.phone());
    String email = blankToNull(request.email());
    ClientIdentityDocumentType type = parseDocumentType(request.identityDocumentType());
    String[] rucAndDocument =
        applyDocumentTypeInvariant(
            type, blankToNull(request.ruc()), blankToNull(request.identityDocumentNumber()));
    String ruc = rucAndDocument[0];
    String identityDocumentNumber = rucAndDocument[1];

    if (isRucFormatCheckApplicable(type) && ruc != null && !ParaguayRucValidator.isValid(ruc)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_FORMAT");
    }
    // Only a RUC being changed: an old wrong one must not block editing the rest of the profile.
    if (isRucFormatCheckApplicable(type)
        && !Objects.equals(ruc, client.getRuc())
        && ParaguayRucValidator.hasWrongCheckDigit(ruc)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RUC_CHECK_DIGIT");
    }

    ClientAcquisitionChannel channel = parseAcquisitionChannel(request.acquisitionChannel());
    validateBirthday(request);
    String channelOther = acquisitionChannelOther(channel, request.acquisitionChannelOther());

    client.setFullName(fullName);
    client.setPhone(phone);
    client.setEmail(email);
    client.setRuc(ruc);
    client.setIdentityDocumentNumber(identityDocumentNumber);
    client.setIdentityDocumentType(type);
    client.setTaxpayerType(parseTaxpayerType(request.taxpayerType()));
    client.setBusinessName(businessName(request.businessName()));
    client.setAddress(blankToNull(request.address()));
    client.setDepartmentCode(blankToNull(request.departmentCode()));
    client.setDepartmentName(blankToNull(request.departmentName()));
    client.setCityCode(blankToNull(request.cityCode()));
    client.setCityName(blankToNull(request.cityName()));
    applyProfileExtras(client, request, channel, channelOther);
    // HU-WAP-03 criterio 8: a consent given for the old number is not valid for the new one.
    if (WhatsAppConsentService.invalidateIfPhoneChanged(client)) {
      log.info(
          "WhatsApp consent cleared after a phone change tenantId={} clientId={}",
          tenantId,
          clientId);
    }
    clientRepository.save(client);
    return toResponse(client, visits(tenantId, client));
  }

  /**
   * HU-WAP-03: the salon turns the client's WhatsApp consent on or off ("Acepta recibir avisos por
   * WhatsApp"). The consent is recorded for the client's CURRENT phone. Withdrawing takes effect at
   * once: queued messages are cancelled when they are about to be sent (RT-11).
   */
  @Transactional
  public ClientResponse setWhatsAppConsent(long tenantId, long clientId, boolean optIn) {
    Client client =
        clientRepository
            .findByIdAndTenant_Id(clientId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
    rejectGeneric(client);
    if (!client.isActive()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_INACTIVE");
    }
    Instant now = Instant.now();
    if (optIn) {
      String e164 =
          WhatsAppConsentService.normalize(client.getPhone())
              .orElseThrow(
                  () ->
                      new ResponseStatusException(
                          HttpStatus.BAD_REQUEST, "WHATSAPP_CLIENT_PHONE_INVALID"));
      if (whatsAppConsent.isOptedOut(e164)) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "WHATSAPP_PHONE_OPTED_OUT");
      }
      client.setWhatsappOptIn(true);
      client.setWhatsappOptInAt(now);
      client.setWhatsappOptInSource(WhatsAppConsentService.SOURCE_STAFF);
      client.setWhatsappOptInPhone(e164);
      client.setWhatsappOptOutAt(null);
    } else {
      client.setWhatsappOptIn(false);
      client.setWhatsappOptInPhone(null);
      client.setWhatsappOptOutAt(now);
    }
    clientRepository.save(client);
    return toResponse(client, visits(tenantId, client));
  }

  /**
   * The tenant's generic "cliente ocasional", created on first use. Owns the fichas of turnos
   * booked without a registered client, so those follow the same circuit as any other client.
   */
  @Transactional
  public Client getOrCreateGenericClient(long tenantId) {
    return clientRepository
        .findFirstByTenant_IdAndGenericTrue(tenantId)
        .orElseGet(
            () -> {
              Tenant tenant =
                  tenantRepository
                      .findById(tenantId)
                      .orElseThrow(
                          () ->
                              new ResponseStatusException(
                                  HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND"));
              Client generic = new Client();
              generic.setTenant(tenant);
              generic.setFullName(GENERIC_CLIENT_NAME);
              generic.setActive(true);
              generic.setGeneric(true);
              generic.setVisitCount(0);
              return clientRepository.save(generic);
            });
  }

  private static void rejectGeneric(Client client) {
    if (client.isGeneric()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_GENERIC_READ_ONLY");
    }
  }

  @Transactional
  public ClientResponse deactivate(long tenantId, long clientId) {
    Client client =
        clientRepository
            .findByIdAndTenant_Id(clientId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
    rejectGeneric(client);
    client.setActive(false);
    clientRepository.save(client);
    return toResponse(client, visits(tenantId, client));
  }

  @Transactional
  public ClientResponse activate(long tenantId, long clientId) {
    Client client =
        clientRepository
            .findByIdAndTenant_Id(clientId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
    rejectGeneric(client);
    // HU-117: a ficha merged into another (HU-112) stays archived; bringing it back would recreate
    // the duplicate the salon just got rid of.
    if (client.getMergedIntoClientId() != null) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_MERGED");
    }
    client.setActive(true);
    clientRepository.save(client);
    return toResponse(client, visits(tenantId, client));
  }

  private static String blankToNull(String value) {
    if (value == null || value.isBlank()) return null;
    return value.trim();
  }

  private static ClientIdentityDocumentType parseDocumentType(String raw) {
    if (raw == null || raw.isBlank()) return null;
    try {
      return ClientIdentityDocumentType.valueOf(raw);
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_IDENTITY_DOCUMENT_TYPE");
    }
  }

  /** HU-69: day + month together, optional year, real date, not in the future. */
  private void validateBirthday(ClientRequest request) {
    LocalDate today = LocalDate.now(timeProperties.zoneId());
    if (!ClientBirthday.isValid(
        request.birthdayDay(), request.birthdayMonth(), request.birthdayYear(), today)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_BIRTHDAY");
    }
  }

  private static ClientAcquisitionChannel parseAcquisitionChannel(String raw) {
    if (raw == null || raw.isBlank()) return null;
    try {
      return ClientAcquisitionChannel.valueOf(raw);
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_ACQUISITION_CHANNEL");
    }
  }

  /** The free-text detail only exists for OTRO, and is capped at 100 characters. */
  private static String acquisitionChannelOther(ClientAcquisitionChannel channel, String raw) {
    String other = channel == ClientAcquisitionChannel.OTRO ? blankToNull(raw) : null;
    if (other != null && other.length() > ACQUISITION_CHANNEL_OTHER_MAX) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "ACQUISITION_CHANNEL_OTHER_TOO_LONG");
    }
    return other;
  }

  private static void applyProfileExtras(
      Client client, ClientRequest request, ClientAcquisitionChannel channel, String channelOther) {
    client.setBirthdayDay(request.birthdayDay());
    client.setBirthdayMonth(request.birthdayMonth());
    client.setBirthdayYear(request.birthdayYear());
    client.setAcquisitionChannel(channel);
    client.setAcquisitionChannelOther(channelOther);
  }

  /** Razón social: trimmed and upper-cased like the name; blank = none (bill to the name). */
  private static String businessName(String raw) {
    String trimmed = blankToNull(raw);
    return trimmed == null ? null : trimmed.trim().toUpperCase(Locale.ROOT);
  }

  private static ClientTaxpayerType parseTaxpayerType(String raw) {
    if (raw == null || raw.isBlank()) return null;
    try {
      return ClientTaxpayerType.valueOf(raw);
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_TAXPAYER_TYPE");
    }
  }

  /**
   * Enforces that RUC and identity-document-number never coexist once a type is explicit: {@code
   * RUC} clears the document number, any other concrete type clears the RUC, and {@code INNOMINADO}
   * clears both. A {@code null} type (legacy caller not sending one) leaves both fields untouched,
   * preserving pre-existing behavior.
   */
  private static String[] applyDocumentTypeInvariant(
      ClientIdentityDocumentType type, String ruc, String identityDocumentNumber) {
    if (type == ClientIdentityDocumentType.RUC) {
      return new String[] {ruc, null};
    }
    if (type == ClientIdentityDocumentType.INNOMINADO) {
      return new String[] {null, null};
    }
    if (type != null) {
      return new String[] {null, identityDocumentNumber};
    }
    return new String[] {ruc, identityDocumentNumber};
  }

  private static boolean isRucFormatCheckApplicable(ClientIdentityDocumentType type) {
    return type == null || type == ClientIdentityDocumentType.RUC;
  }

  /**
   * Visits = CLOSED service records plus ISSUED invoices without a ficha that billed a service,
   * counted on read. The stored {@code clients.visit_count} was never incremented anywhere (always
   * 0), so it is no longer used.
   */
  record Visits(int count, Instant lastVisitAt) {
    static final Visits NONE = new Visits(0, null);
  }

  private Visits visits(long tenantId, Client client) {
    if (client.getId() == null) return Visits.NONE;
    return visitsByClient(tenantId, List.of(client.getId()))
        .getOrDefault(client.getId(), Visits.NONE);
  }

  private Map<Long, Visits> visitsByClient(long tenantId, List<Long> clientIds) {
    Map<Long, Visits> visits = new HashMap<>();
    for (Object[] row :
        serviceRecordRepository.countByClientIds(tenantId, ServiceRecordStatus.CLOSED, clientIds)) {
      visits.put((Long) row[0], new Visits(((Number) row[1]).intValue(), (Instant) row[2]));
    }
    // Invoices issued without a ficha also count, when they billed at least one service.
    for (Object[] row :
        serviceRecordRepository.countInvoiceOnlyVisitsByClientIds(tenantId, clientIds)) {
      Visits other = new Visits(((Number) row[1]).intValue(), (Instant) row[2]);
      visits.merge(
          (Long) row[0],
          other,
          (a, b) ->
              new Visits(
                  a.count() + b.count(),
                  a.lastVisitAt() == null
                          || (b.lastVisitAt() != null && b.lastVisitAt().isAfter(a.lastVisitAt()))
                      ? b.lastVisitAt()
                      : a.lastVisitAt()));
    }
    return visits;
  }

  /** HU-112: the list view of these clients (visit count and last visit included). */
  @Transactional(readOnly = true)
  public List<ClientResponse> responsesFor(long tenantId, List<Client> clients) {
    return withVisits(tenantId, clients);
  }

  private List<ClientResponse> withVisits(long tenantId, List<Client> clients) {
    if (clients.isEmpty()) return List.of();
    Map<Long, Visits> visits =
        visitsByClient(tenantId, clients.stream().map(Client::getId).toList());
    return clients.stream()
        .map(c -> toResponse(c, visits.getOrDefault(c.getId(), Visits.NONE)))
        .toList();
  }

  static ClientResponse toResponse(Client c, Visits visits) {
    return new ClientResponse(
        c.getId(),
        c.getFullName(),
        c.getPhone(),
        c.getEmail(),
        c.getRuc(),
        c.isActive(),
        visits.count(),
        c.getIdentityDocumentNumber(),
        c.getAddress(),
        c.getDepartmentCode(),
        c.getDepartmentName(),
        c.getCityCode(),
        c.getCityName(),
        c.getIdentityDocumentType() == null ? null : c.getIdentityDocumentType().name(),
        c.getTaxpayerType() == null ? null : c.getTaxpayerType().name(),
        c.getBirthdayDay(),
        c.getBirthdayMonth(),
        c.getBirthdayYear(),
        c.getAcquisitionChannel() == null ? null : c.getAcquisitionChannel().name(),
        c.getAcquisitionChannelOther(),
        visits.lastVisitAt() == null ? null : visits.lastVisitAt().toString(),
        c.isWhatsappOptIn(),
        c.getWhatsappOptInAt() == null ? null : c.getWhatsappOptInAt().toString(),
        c.getWhatsappOptInSource(),
        c.getBusinessName());
  }
}
