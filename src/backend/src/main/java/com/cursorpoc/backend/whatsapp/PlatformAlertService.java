package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.PlatformAlert;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.PlatformAlertRepository;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

/**
 * Alerting for platform administrators (HU-WAP-02, criterio 3; HU-WAP-08, criterio 6). Every alert
 * is also logged at ERROR. An open alert with the same category and subject is not duplicated, and
 * only a NEW one is emailed to the platform administrators (after the transaction commits, and a
 * failed email never undoes the work that raised it).
 */
@Service
public class PlatformAlertService {

  private static final Logger log = LoggerFactory.getLogger(PlatformAlertService.class);

  private final PlatformAlertRepository repository;
  private final AppUserRepository users;
  private final FallbackEmailSender email;

  public PlatformAlertService(
      PlatformAlertRepository repository, AppUserRepository users, FallbackEmailSender email) {
    this.repository = repository;
    this.users = users;
    this.email = email;
  }

  @Transactional
  public void raise(String category, String subject, String detail) {
    log.error("PLATFORM ALERT category={} subject={} detail={}", category, subject, detail);
    if (repository
        .findFirstByCategoryAndSubjectAndAcknowledgedAtIsNull(category, subject)
        .isPresent()) {
      return;
    }
    PlatformAlert alert = new PlatformAlert();
    alert.setCategory(category);
    alert.setSubject(subject);
    alert.setDetail(detail == null ? null : detail.substring(0, Math.min(detail.length(), 500)));
    alert.setCreatedAt(Instant.now());
    repository.save(alert);
    emailAdmins(category, subject, detail);
  }

  private void emailAdmins(String category, String subject, String detail) {
    String body =
        "Alerta de la plataforma: "
            + category
            + "\nSujeto: "
            + subject
            + (detail == null ? "" : "\nDetalle: " + detail)
            + "\n\nVer y reconocer en la vista de WhatsApp de la plataforma.";
    Runnable send =
        () -> {
          try {
            for (String to : adminEmails()) {
              email.send(to, "[Plataforma] " + category, body);
            }
          } catch (RuntimeException e) {
            log.error("PLATFORM ALERT email failed category={} error={}", category, e.toString());
          }
        };
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              send.run();
            }
          });
    } else {
      send.run();
    }
  }

  private List<String> adminEmails() {
    return users.findByRole(UserRole.PLATFORM_ADMIN).stream()
        .map(AppUser::getEmail)
        .filter(e -> e != null && !e.isBlank())
        .distinct()
        .toList();
  }

  /** Closes the open alerts of a category and subject (the condition went away). */
  @Transactional
  public void resolveAll(String categoryPrefix, String subject) {
    for (PlatformAlert a : repository.findByAcknowledgedAtIsNullOrderByCreatedAtDesc()) {
      if (a.getCategory().startsWith(categoryPrefix) && a.getSubject().equals(subject)) {
        a.setAcknowledgedAt(Instant.now());
      }
    }
  }

  @Transactional(readOnly = true)
  public List<PlatformAlert> listOpen() {
    return repository.findByAcknowledgedAtIsNullOrderByCreatedAtDesc();
  }

  @Transactional
  public void acknowledge(long id) {
    PlatformAlert a =
        repository
            .findById(id)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ALERT_NOT_FOUND"));
    if (a.getAcknowledgedAt() == null) {
      a.setAcknowledgedAt(Instant.now());
    }
  }
}
