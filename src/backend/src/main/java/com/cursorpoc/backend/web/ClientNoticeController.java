package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.notice.ClientNoticeLogService;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.dto.ClientNoticeItem;
import com.cursorpoc.backend.web.dto.PageResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-106: «Avisos enviados» — the log of the WhatsApp messages and emails sent to the salon's
 * clients, for the salon's administrator only. Read-only; the tenant is always the caller's own.
 */
@RestController
@RequestMapping("/api/client-notices")
public class ClientNoticeController {

  private static final Logger log = LoggerFactory.getLogger(ClientNoticeController.class);

  private final ClientNoticeLogService service;

  public ClientNoticeController(ClientNoticeLogService service) {
    this.service = service;
  }

  @GetMapping
  public PageResponse<ClientNoticeItem> list(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @RequestParam(required = false) String channel,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to,
      @RequestParam(required = false) String q,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    if (principal == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (principal.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    long tenantId = principal.getTenantId();
    log.info("GET /api/client-notices method=GET tenantId={}", tenantId);
    PageResponse<ClientNoticeItem> out =
        service.search(tenantId, channel, status, from, to, q, page, size);
    log.info(
        "GET /api/client-notices method=GET tenantId={} status=200 total={}",
        tenantId,
        out.totalElements());
    return out;
  }
}
