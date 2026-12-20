package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.PublicBookingGate;
import com.cursorpoc.backend.booking.PublicManageService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-06: the management link of a turno ({@code /r/<slug>/turno/<token>}). Same rules as the rest
 * of the public API: the salon comes only from the slug (RT-02), a salon that is not open answers
 * the neutral body (RT-01), and a bad link answers one identical 404 (criterio 8). The token is in
 * the path and is never logged.
 */
@RestController
@RequestMapping("/api/public/booking/{slug}/manage/{token}")
public class PublicManageController {

  public record CancelRequest(String reason) {}

  public record RescheduleRequest(String startAt) {}

  private final PublicBookingGate gate;
  private final PublicManageService service;

  public PublicManageController(PublicBookingGate gate, PublicManageService service) {
    this.gate = gate;
    this.service = service;
  }

  @GetMapping
  public ResponseEntity<Object> view(
      @PathVariable String slug, @PathVariable String token, HttpServletRequest request) {
    return gate.run(
        "GET /api/public/booking/{slug}/manage/{token}",
        "GET",
        slug,
        request,
        salon -> service.view(salon, token));
  }

  @PostMapping("/confirm")
  public ResponseEntity<Object> confirm(
      @PathVariable String slug, @PathVariable String token, HttpServletRequest request) {
    return gate.run(
        "POST /api/public/booking/{slug}/manage/{token}/confirm",
        "POST",
        slug,
        request,
        salon -> service.confirm(salon, token));
  }

  @PostMapping("/cancel")
  public ResponseEntity<Object> cancel(
      @PathVariable String slug,
      @PathVariable String token,
      @RequestBody(required = false) CancelRequest body,
      HttpServletRequest request) {
    return gate.run(
        "POST /api/public/booking/{slug}/manage/{token}/cancel",
        "POST",
        slug,
        request,
        salon -> service.cancel(salon, token, body == null ? null : body.reason()));
  }

  @GetMapping("/availability")
  public ResponseEntity<Object> days(
      @PathVariable String slug,
      @PathVariable String token,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      HttpServletRequest request) {
    return gate.run(
        "GET /api/public/booking/{slug}/manage/{token}/availability",
        "GET",
        slug,
        request,
        salon -> service.days(salon, token, from, to));
  }

  @GetMapping("/availability/day")
  public ResponseEntity<Object> day(
      @PathVariable String slug,
      @PathVariable String token,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      HttpServletRequest request) {
    return gate.run(
        "GET /api/public/booking/{slug}/manage/{token}/availability/day",
        "GET",
        slug,
        request,
        salon -> service.day(salon, token, date));
  }

  @PostMapping("/reschedule")
  public ResponseEntity<Object> reschedule(
      @PathVariable String slug,
      @PathVariable String token,
      @RequestBody RescheduleRequest body,
      HttpServletRequest request) {
    return gate.run(
        "POST /api/public/booking/{slug}/manage/{token}/reschedule",
        "POST",
        slug,
        request,
        salon ->
            service.reschedule(salon, token, parseStart(body == null ? null : body.startAt())));
  }

  private static Instant parseStart(String raw) {
    try {
      return Instant.parse(raw == null ? "" : raw.trim());
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_START");
    }
  }
}
