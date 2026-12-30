package com.cursorpoc.backend.service;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientDuplicateDismissal;
import com.cursorpoc.backend.repository.ClientDuplicateDismissalRepository;
import com.cursorpoc.backend.repository.ClientMergeRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.util.ClientIdentity;
import com.cursorpoc.backend.util.PhoneNumberNormalizer;
import com.cursorpoc.backend.web.dto.ClientDuplicateDtos;
import com.cursorpoc.backend.web.dto.ClientResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-112: finds fichas of the same person (HU-144: same normalized phone AND same CI / RUC, the
 * name never counts), lets the salon dismiss a pair («No es la misma persona») and merges two
 * fichas into one.
 *
 * <p>A merge never deletes: the merged ficha is archived and points to the one kept. Turnos,
 * comprobantes, fichas de servicio, avisos, alergias and pruebas de parche move to the kept ficha.
 */
@Service
public class ClientDuplicateService {

  private static final Logger log = LoggerFactory.getLogger(ClientDuplicateService.class);
  private static final int NOTES_MAX = 2000;

  private final ClientRepository clients;
  private final ClientDuplicateDismissalRepository dismissals;
  private final ClientMergeRepository merges;
  private final ClientService clientService;

  public ClientDuplicateService(
      ClientRepository clients,
      ClientDuplicateDismissalRepository dismissals,
      ClientMergeRepository merges,
      ClientService clientService) {
    this.clients = clients;
    this.dismissals = dismissals;
    this.merges = merges;
    this.clientService = clientService;
  }

  /** The pool split into groups of fichas that are the same person (same identity key). */
  static List<List<Client>> groupByIdentity(List<Client> pool) {
    Map<String, List<Client>> byKey = new LinkedHashMap<>();
    for (Client c : pool) {
      ClientIdentity.key(c).ifPresent(k -> byKey.computeIfAbsent(k, x -> new ArrayList<>()).add(c));
    }
    return new ArrayList<>(byKey.values());
  }

  @Transactional(readOnly = true)
  public ClientDuplicateDtos.Groups list(long tenantId) {
    // HU-144: fichas that share a phone+document key are the same person.
    List<Client> pool = clients.findByTenant_IdAndActiveTrueAndGenericFalse(tenantId);
    List<List<Client>> byIdentity = groupByIdentity(pool);
    Set<String> dismissed = new HashSet<>();
    for (ClientDuplicateDismissal d : dismissals.findByTenantId(tenantId)) {
      dismissed.add(d.getClientLowId() + ":" + d.getClientHighId());
    }
    Instant now = Instant.now();
    List<ClientDuplicateDtos.Group> groups = new ArrayList<>();
    for (List<Client> same : byIdentity) {
      if (same.size() < 2) continue;
      same.sort(Comparator.comparing(Client::getId));
      // A ficha stays in the group while it has at least one partner it was not dismissed with.
      List<Client> shown = new ArrayList<>();
      for (Client a : same) {
        for (Client b : same) {
          if (a != b
              && !dismissed.contains(
                  Math.min(a.getId(), b.getId()) + ":" + Math.max(a.getId(), b.getId()))) {
            shown.add(a);
            break;
          }
        }
      }
      if (shown.size() < 2) continue;
      Map<Long, ClientResponse> responses = new HashMap<>();
      for (ClientResponse r : clientService.responsesFor(tenantId, shown)) {
        responses.put(r.id(), r);
      }
      List<ClientDuplicateDtos.Member> members = new ArrayList<>();
      for (Client c : shown) {
        ClientMergeRepository.Counts n = merges.counts(tenantId, c.getId(), now);
        members.add(
            new ClientDuplicateDtos.Member(
                responses.get(c.getId()),
                n.appointments(),
                n.invoices(),
                n.serviceRecords(),
                n.nextAppointmentAt() == null ? null : n.nextAppointmentAt().toString(),
                c.getCreatedAt() == null ? null : c.getCreatedAt().toString()));
      }
      // The ficha with the most history first: it is the one the screen preselects.
      members.sort(
          Comparator.comparingLong(
                  (ClientDuplicateDtos.Member m) ->
                      m.appointments() + m.invoices() + m.serviceRecords())
              .reversed()
              .thenComparing(m -> m.client().id()));
      ClientResponse first = members.get(0).client();
      // The document the ficha shows: by its type; without a type, the RUC first.
      String document =
          "RUC".equals(first.identityDocumentType())
              ? first.ruc()
              : first.identityDocumentType() != null
                  ? first.identityDocumentNumber()
                  : (first.ruc() != null && !first.ruc().isBlank()
                      ? first.ruc()
                      : first.identityDocumentNumber());
      groups.add(new ClientDuplicateDtos.Group(first.fullName(), first.phone(), document, members));
    }
    groups.sort(Comparator.comparing(ClientDuplicateDtos.Group::fullName));
    return new ClientDuplicateDtos.Groups(groups);
  }

  @Transactional
  public void dismiss(long tenantId, long clientId, long otherId, String byEmail) {
    if (clientId == otherId) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CLIENT_MERGE_SAME");
    }
    load(tenantId, clientId);
    load(tenantId, otherId);
    long low = Math.min(clientId, otherId);
    long high = Math.max(clientId, otherId);
    if (!dismissals.existsByTenantIdAndClientLowIdAndClientHighId(tenantId, low, high)) {
      dismissals.save(new ClientDuplicateDismissal(tenantId, low, high, byEmail));
    }
    log.info("CLIENT duplicate pair dismissed tenantId={} a={} b={}", tenantId, low, high);
  }

  public record Merged(
      ClientResponse client, long mergedClientId, ClientMergeRepository.Moved moved) {}

  /** Merges {@code mergeId} into {@code keepId}. {@code chosenEmail} null keeps the kept one. */
  @Transactional
  public Merged merge(long tenantId, long keepId, long mergeId, String chosenEmail) {
    if (keepId == mergeId) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CLIENT_MERGE_SAME");
    }
    Client keep = load(tenantId, keepId);
    Client gone = load(tenantId, mergeId);
    if (!keep.isActive() || !gone.isActive()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENT_INACTIVE");
    }
    if (!ClientIdentity.same(keep, gone)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "CLIENTS_NOT_DUPLICATES");
    }
    String keepEmail = blankToNull(keep.getEmail());
    String goneEmail = blankToNull(gone.getEmail());
    String finalEmail = keepEmail != null ? keepEmail : goneEmail;
    if (chosenEmail != null && !chosenEmail.isBlank()) {
      String wanted = chosenEmail.trim();
      boolean ok =
          wanted.equalsIgnoreCase(keepEmail == null ? "" : keepEmail)
              || wanted.equalsIgnoreCase(goneEmail == null ? "" : goneEmail);
      if (!ok) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CLIENT_MERGE_EMAIL_INVALID");
      }
      finalEmail =
          wanted.equalsIgnoreCase(keepEmail == null ? "" : keepEmail) ? keepEmail : goneEmail;
    }
    String droppedEmail = null;
    if (keepEmail != null && goneEmail != null && !keepEmail.equalsIgnoreCase(goneEmail)) {
      droppedEmail = finalEmail.equalsIgnoreCase(keepEmail) ? goneEmail : keepEmail;
    }

    ClientMergeRepository.Moved moved = merges.moveAll(tenantId, mergeId, keepId);

    // moveAll cleared the persistence context: reload before touching the fichas.
    keep = load(tenantId, keepId);
    gone = load(tenantId, mergeId);
    absorb(keep, gone, finalEmail, droppedEmail);
    gone.setActive(false);
    gone.setMergedIntoClientId(keepId);
    gone.setMergedAt(Instant.now());
    clients.save(keep);
    clients.save(gone);
    dismissals.deleteInvolving(tenantId, List.of(mergeId));
    log.info(
        "CLIENT merged tenantId={} kept={} merged={} appointments={} invoices={} records={}",
        tenantId,
        keepId,
        mergeId,
        moved.appointments(),
        moved.invoices(),
        moved.serviceRecords());
    ClientResponse response = clientService.responsesFor(tenantId, List.of(keep)).get(0);
    return new Merged(response, mergeId, moved);
  }

  private Client load(long tenantId, long id) {
    return clients
        .findByIdAndTenant_Id(id, tenantId)
        .filter(c -> !c.isGeneric())
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
  }

  /** Fills the kept ficha with what only the merged one had; never overwrites the kept one. */
  private static void absorb(Client keep, Client gone, String email, String droppedEmail) {
    keep.setEmail(email);
    if (isBlank(keep.getPhone())) keep.setPhone(gone.getPhone());
    if (isBlank(keep.getRuc()) && !isBlank(gone.getRuc())) {
      keep.setRuc(gone.getRuc());
      if (keep.getTaxpayerType() == null) keep.setTaxpayerType(gone.getTaxpayerType());
      if (keep.getIdentityDocumentType() == null) {
        keep.setIdentityDocumentType(gone.getIdentityDocumentType());
      }
    }
    if (isBlank(keep.getIdentityDocumentNumber())) {
      keep.setIdentityDocumentNumber(gone.getIdentityDocumentNumber());
      if (keep.getIdentityDocumentType() == null) {
        keep.setIdentityDocumentType(gone.getIdentityDocumentType());
      }
    }
    if (isBlank(keep.getBusinessName())) keep.setBusinessName(gone.getBusinessName());
    if (isBlank(keep.getAddress())) {
      keep.setAddress(gone.getAddress());
      keep.setDepartmentCode(gone.getDepartmentCode());
      keep.setDepartmentName(gone.getDepartmentName());
      keep.setCityCode(gone.getCityCode());
      keep.setCityName(gone.getCityName());
    }
    if (keep.getBirthdayDay() == null && gone.getBirthdayDay() != null) {
      keep.setBirthdayDay(gone.getBirthdayDay());
      keep.setBirthdayMonth(gone.getBirthdayMonth());
      keep.setBirthdayYear(gone.getBirthdayYear());
    }
    if (keep.getAcquisitionChannel() == null) {
      keep.setAcquisitionChannel(gone.getAcquisitionChannel());
      keep.setAcquisitionChannelOther(gone.getAcquisitionChannelOther());
    }
    if (isBlank(keep.getColorFormula()) && !isBlank(gone.getColorFormula())) {
      keep.setColorFormula(gone.getColorFormula());
      keep.setColorFormulaUpdatedAt(gone.getColorFormulaUpdatedAt());
      keep.setColorFormulaUpdatedBy(gone.getColorFormulaUpdatedBy());
    }
    // Notes: both are kept (the other ficha's text is appended); the dropped email is written down.
    StringBuilder notes = new StringBuilder(keep.getNotes() == null ? "" : keep.getNotes().trim());
    if (!isBlank(gone.getNotes()) && !gone.getNotes().trim().equals(notes.toString())) {
      if (notes.length() > 0) notes.append("\n");
      notes.append("Ficha fusionada: ").append(gone.getNotes().trim());
    }
    if (droppedEmail != null) {
      if (notes.length() > 0) notes.append("\n");
      notes.append("Email anterior (ficha fusionada): ").append(droppedEmail);
    }
    if (notes.length() > 0) {
      String out = notes.length() > NOTES_MAX ? notes.substring(0, NOTES_MAX) : notes.toString();
      if (!out.equals(keep.getNotes())) {
        keep.setNotes(out);
        keep.setNotesUpdatedAt(Instant.now());
        keep.setNotesUpdatedBy("Fusión de fichas");
      }
    }
    if (gone.getCreatedAt() != null
        && (keep.getCreatedAt() == null || gone.getCreatedAt().isBefore(keep.getCreatedAt()))) {
      keep.setCreatedAt(gone.getCreatedAt());
    }
    // WhatsApp: an opt-out always survives; an opt-in only when it was given for this very phone.
    if (gone.getWhatsappOptOutAt() != null && keep.getWhatsappOptOutAt() == null) {
      keep.setWhatsappOptOutAt(gone.getWhatsappOptOutAt());
      keep.setWhatsappOptIn(false);
    } else if (!keep.isWhatsappOptIn()
        && keep.getWhatsappOptOutAt() == null
        && gone.isWhatsappOptIn()
        && gone.getWhatsappOptOutAt() == null
        && PhoneNumberNormalizer.normalize(keep.getPhone())
            .equals(PhoneNumberNormalizer.normalize(gone.getWhatsappOptInPhone()))) {
      keep.setWhatsappOptIn(true);
      keep.setWhatsappOptInAt(gone.getWhatsappOptInAt());
      keep.setWhatsappOptInSource(gone.getWhatsappOptInSource());
      keep.setWhatsappOptInPhone(gone.getWhatsappOptInPhone());
    }
  }

  private static boolean isBlank(String s) {
    return s == null || s.isBlank();
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
