package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.ClientDuplicateService;
import com.cursorpoc.backend.service.ClientService;
import com.cursorpoc.backend.service.ClientSummaryService;
import com.cursorpoc.backend.service.ClientTechnicalSheetService;
import com.cursorpoc.backend.web.dto.ClientCreateResponse;
import com.cursorpoc.backend.web.dto.ClientDuplicateDtos;
import com.cursorpoc.backend.web.dto.ClientRequest;
import com.cursorpoc.backend.web.dto.ClientResponse;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse;
import com.cursorpoc.backend.web.dto.ClientTechnicalSheetRequest;
import com.cursorpoc.backend.web.dto.ClientTechnicalSheetResponse;
import com.cursorpoc.backend.web.dto.PageResponse;
import com.cursorpoc.backend.web.dto.WhatsAppConsentRequest;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import jakarta.validation.Valid;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/clients")
public class ClientController {

  private static final Logger log = LoggerFactory.getLogger(ClientController.class);

  private final ClientService clientService;
  private final ClientSummaryService clientSummaryService;
  private final ClientTechnicalSheetService clientTechnicalSheetService;
  private final WhatsAppAccess whatsAppAccess;
  private final ClientDuplicateService duplicates;

  public ClientController(
      ClientService clientService,
      ClientSummaryService clientSummaryService,
      ClientTechnicalSheetService clientTechnicalSheetService,
      WhatsAppAccess whatsAppAccess,
      ClientDuplicateService duplicates) {
    this.duplicates = duplicates;
    this.whatsAppAccess = whatsAppAccess;
    this.clientService = clientService;
    this.clientSummaryService = clientSummaryService;
    this.clientTechnicalSheetService = clientTechnicalSheetService;
  }

  @GetMapping
  public List<ClientResponse> search(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam(name = "q", required = false) String q,
      @RequestParam(name = "active", required = false) Boolean active,
      @RequestParam(name = "withRuc", required = false) Boolean withRuc,
      @RequestParam(name = "isNew", required = false) Boolean isNew) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("GET /api/clients tenantId={}", principal.getTenantId());
    List<ClientResponse> result =
        clientService.search(principal.getTenantId(), q, active, withRuc, isNew);
    if (principal.getRole() == UserRole.PROFESSIONAL) {
      // HU-68 AC12: professionals search by name only and never see personal data.
      result = ClientService.nameOnlyForProfessional(result, q);
    }
    log.info("GET /api/clients tenantId={} status=200", principal.getTenantId());
    return result;
  }

  @GetMapping("/page")
  public PageResponse<ClientResponse> searchPaged(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam(name = "q", required = false) String q,
      @RequestParam(name = "active", required = false) Boolean active,
      @RequestParam(name = "withRuc", required = false) Boolean withRuc,
      @RequestParam(name = "isNew", required = false) Boolean isNew,
      @RequestParam(name = "page", defaultValue = "0") int page,
      @RequestParam(name = "size", defaultValue = "10") int size) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info(
        "GET /api/clients/page tenantId={} page={} size={}", principal.getTenantId(), page, size);
    try {
      PageResponse<ClientResponse> response =
          clientService.searchPaged(principal.getTenantId(), q, active, withRuc, isNew, page, size);
      log.info(
          "GET /api/clients/page tenantId={} status=200 total={}",
          principal.getTenantId(),
          response.totalElements());
      return response;
    } catch (ResponseStatusException ex) {
      log.error(
          "GET /api/clients/page tenantId={} status={}",
          principal.getTenantId(),
          ex.getStatusCode().value());
      throw ex;
    }
  }

  /**
   * HU-112: fichas that look like the same person (same name and same phone). Admin only: the
   * professional's allow-list never reaches it.
   */
  @GetMapping("/duplicates")
  public ClientDuplicateDtos.Groups listDuplicates(
      @AuthenticationPrincipal FemmeUserPrincipal principal) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("GET /api/clients/duplicates tenantId={}", principal.getTenantId());
    ClientDuplicateDtos.Groups result = duplicates.list(principal.getTenantId());
    log.info(
        "GET /api/clients/duplicates tenantId={} status=200 groups={}",
        principal.getTenantId(),
        result.groups().size());
    return result;
  }

  /** HU-112: merges {@code mergeClientId} into the client of the path (kept). */
  @PostMapping("/{id}/merge")
  public ClientDuplicateDtos.MergeResponse mergeDuplicate(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody ClientDuplicateDtos.MergeRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info(
        "POST /api/clients/{}/merge tenantId={} merge={}",
        id,
        principal.getTenantId(),
        request.mergeClientId());
    try {
      ClientDuplicateService.Merged merged =
          duplicates.merge(principal.getTenantId(), id, request.mergeClientId(), request.email());
      log.info("POST /api/clients/{}/merge tenantId={} status=200", id, principal.getTenantId());
      return new ClientDuplicateDtos.MergeResponse(
          merged.client(),
          merged.mergedClientId(),
          merged.moved().appointments(),
          merged.moved().invoices(),
          merged.moved().serviceRecords());
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/clients/{}/merge tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }

  /** HU-112: «No es la misma persona» — the pair is never suggested again. */
  @PostMapping("/{id}/not-duplicate")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void notDuplicate(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody ClientDuplicateDtos.NotDuplicateRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info(
        "POST /api/clients/{}/not-duplicate tenantId={} other={}",
        id,
        principal.getTenantId(),
        request.otherClientId());
    try {
      duplicates.dismiss(
          principal.getTenantId(), id, request.otherClientId(), principal.getUsername());
      log.info(
          "POST /api/clients/{}/not-duplicate tenantId={} status=200", id, principal.getTenantId());
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/clients/{}/not-duplicate tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }

  @GetMapping("/{id}")
  public ClientResponse getById(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("GET /api/clients/{} tenantId={}", id, principal.getTenantId());
    ClientResponse result = clientService.getById(principal.getTenantId(), id);
    log.info("GET /api/clients/{} tenantId={} status=200", id, principal.getTenantId());
    return result;
  }

  /** HU-67: profile summary (usual professional, last services/products, spend). Admin only. */
  @GetMapping("/{id}/summary")
  public ClientSummaryResponse getSummary(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("GET /api/clients/{}/summary tenantId={}", id, principal.getTenantId());
    try {
      ClientSummaryResponse result = clientSummaryService.getSummary(principal.getTenantId(), id);
      log.info("GET /api/clients/{}/summary tenantId={} status=200", id, principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "GET /api/clients/{}/summary tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode().value());
      throw ex;
    }
  }

  /** HU-68: technical sheet (notes + color formula) — admins and professionals. */
  @GetMapping("/{id}/technical-sheet")
  public ClientTechnicalSheetResponse getTechnicalSheet(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("GET /api/clients/{}/technical-sheet tenantId={}", id, principal.getTenantId());
    try {
      ClientTechnicalSheetResponse result =
          clientTechnicalSheetService.get(principal.getTenantId(), id);
      log.info(
          "GET /api/clients/{}/technical-sheet tenantId={} status=200",
          id,
          principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "GET /api/clients/{}/technical-sheet tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode().value());
      throw ex;
    }
  }

  @PutMapping("/{id}/technical-sheet")
  public ClientTechnicalSheetResponse updateTechnicalSheet(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @RequestBody ClientTechnicalSheetRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("PUT /api/clients/{}/technical-sheet tenantId={}", id, principal.getTenantId());
    try {
      ClientTechnicalSheetResponse result =
          clientTechnicalSheetService.update(principal, id, request);
      log.info(
          "PUT /api/clients/{}/technical-sheet tenantId={} status=200",
          id,
          principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "PUT /api/clients/{}/technical-sheet tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode().value());
      throw ex;
    }
  }

  @PostMapping
  public ClientCreateResponse create(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @Valid @RequestBody ClientRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("POST /api/clients tenantId={}", principal.getTenantId());
    try {
      ClientService.CreateResult result =
          clientService.createOrReuse(principal.getTenantId(), request);
      log.info(
          "POST /api/clients tenantId={} status=200 existing={}",
          principal.getTenantId(),
          result.existing());
      return new ClientCreateResponse(result.client(), result.existing());
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/clients tenantId={} status={}", principal.getTenantId(), ex.getStatusCode());
      throw ex;
    }
  }

  @PutMapping("/{id}")
  public ClientResponse update(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody ClientRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("PUT /api/clients/{} tenantId={}", id, principal.getTenantId());
    try {
      ClientResponse result = clientService.update(principal.getTenantId(), id, request);
      log.info("PUT /api/clients/{} tenantId={} status=200", id, principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "PUT /api/clients/{} tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }

  /**
   * HU-WAP-03: the salon sets the client's WhatsApp consent ("Acepta recibir avisos por WhatsApp").
   * Audited automatically like every mutating call (resource {@code clients}, operation {@code
   * whatsapp-consent}). With the channel's flags off the route answers 403 {@code <FLAG>_DISABLED}
   * (RT-01). The professional never reaches it (ProfessionalAccessPolicy).
   */
  @PutMapping("/{id}/whatsapp-consent")
  public ClientResponse setWhatsAppConsent(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @Valid @RequestBody WhatsAppConsentRequest request) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("PUT /api/clients/{}/whatsapp-consent tenantId={}", id, principal.getTenantId());
    try {
      whatsAppAccess.requireFlags(principal.getTenantId());
      ClientResponse result =
          clientService.setWhatsAppConsent(principal.getTenantId(), id, request.optIn());
      log.info(
          "PUT /api/clients/{}/whatsapp-consent tenantId={} status=200 optIn={}",
          id,
          principal.getTenantId(),
          request.optIn());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "PUT /api/clients/{}/whatsapp-consent tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }

  @PostMapping("/{id}/deactivate")
  public ClientResponse deactivate(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("POST /api/clients/{}/deactivate tenantId={}", id, principal.getTenantId());
    try {
      ClientResponse result = clientService.deactivate(principal.getTenantId(), id);
      log.info(
          "POST /api/clients/{}/deactivate tenantId={} status=200", id, principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/clients/{}/deactivate tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }

  @PostMapping("/{id}/activate")
  public ClientResponse activate(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    log.info("POST /api/clients/{}/activate tenantId={}", id, principal.getTenantId());
    try {
      ClientResponse result = clientService.activate(principal.getTenantId(), id);
      log.info("POST /api/clients/{}/activate tenantId={} status=200", id, principal.getTenantId());
      return result;
    } catch (ResponseStatusException ex) {
      log.error(
          "POST /api/clients/{}/activate tenantId={} status={}",
          id,
          principal.getTenantId(),
          ex.getStatusCode());
      throw ex;
    }
  }
}
