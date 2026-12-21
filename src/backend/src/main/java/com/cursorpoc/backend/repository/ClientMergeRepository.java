package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Repository;

/**
 * HU-112: the counts a salon needs to decide which ficha to keep, and the bulk re-pointing of
 * everything that hangs from a ficha (turnos, comprobantes, fichas de servicio, avisos, alergias,
 * pruebas de parche) when two fichas are merged. One place, so a table that learns about clients
 * later is added here and nowhere else.
 */
@Repository
public class ClientMergeRepository {

  private static final List<AppointmentStatus> OPEN =
      List.of(
          AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.IN_PROGRESS);

  @PersistenceContext private EntityManager em;

  public record Counts(
      long appointments, long invoices, long serviceRecords, Instant nextAppointmentAt) {}

  public Counts counts(long tenantId, long clientId, Instant now) {
    long appts =
        em.createQuery(
                "SELECT COUNT(a) FROM Appointment a WHERE a.tenant.id = :t AND a.client.id = :c",
                Long.class)
            .setParameter("t", tenantId)
            .setParameter("c", clientId)
            .getSingleResult();
    long invoices =
        em.createQuery(
                "SELECT COUNT(i) FROM Invoice i WHERE i.tenant.id = :t AND i.client.id = :c",
                Long.class)
            .setParameter("t", tenantId)
            .setParameter("c", clientId)
            .getSingleResult();
    long records =
        em.createQuery(
                "SELECT COUNT(r) FROM ServiceRecord r WHERE r.tenant.id = :t AND r.client.id = :c",
                Long.class)
            .setParameter("t", tenantId)
            .setParameter("c", clientId)
            .getSingleResult();
    Instant next =
        em.createQuery(
                "SELECT MIN(a.startAt) FROM Appointment a WHERE a.tenant.id = :t AND a.client.id ="
                    + " :c AND a.startAt > :now AND a.status IN :open",
                Instant.class)
            .setParameter("t", tenantId)
            .setParameter("c", clientId)
            .setParameter("now", now)
            .setParameter("open", OPEN)
            .getSingleResult();
    return new Counts(appts, invoices, records, next);
  }

  /** What was moved, for the audit log and the confirmation message. */
  public record Moved(long appointments, long invoices, long serviceRecords) {}

  /** Re-points everything of {@code fromId} to {@code toId}. Same tenant only. */
  public Moved moveAll(long tenantId, long fromId, long toId) {
    Client to = em.getReference(Client.class, toId);
    int appts =
        em.createQuery(
                "UPDATE Appointment a SET a.client = :to"
                    + " WHERE a.tenant.id = :t AND a.client.id = :from")
            .setParameter("t", tenantId)
            .setParameter("from", fromId)
            .setParameter("to", to)
            .executeUpdate();
    int invoices =
        em.createQuery(
                "UPDATE Invoice i SET i.client = :to"
                    + " WHERE i.tenant.id = :t AND i.client.id = :from")
            .setParameter("t", tenantId)
            .setParameter("from", fromId)
            .setParameter("to", to)
            .executeUpdate();
    int records =
        em.createQuery(
                "UPDATE ServiceRecord r SET r.client = :to"
                    + " WHERE r.tenant.id = :t AND r.client.id = :from")
            .setParameter("t", tenantId)
            .setParameter("from", fromId)
            .setParameter("to", to)
            .executeUpdate();
    em.createQuery(
            "UPDATE WhatsAppMessage m SET m.clientId = :to"
                + " WHERE m.tenantId = :t AND m.clientId = :from")
        .setParameter("t", tenantId)
        .setParameter("from", fromId)
        .setParameter("to", toId)
        .executeUpdate();
    em.createQuery(
            "UPDATE ClientNoticeLog n SET n.clientId = :to"
                + " WHERE n.tenantId = :t AND n.clientId = :from")
        .setParameter("t", tenantId)
        .setParameter("from", fromId)
        .setParameter("to", toId)
        .executeUpdate();
    em.createQuery(
            "UPDATE ClientPatchTest p SET p.clientId = :to"
                + " WHERE p.tenantId = :t AND p.clientId = :from")
        .setParameter("t", tenantId)
        .setParameter("from", fromId)
        .setParameter("to", toId)
        .executeUpdate();
    // One allergy profile per client: it moves only when the kept ficha has none (otherwise the
    // kept ficha's profile wins and the old one stays on the archived ficha).
    long keptHasProfile =
        em.createQuery(
                "SELECT COUNT(p) FROM ClientAllergyProfile p WHERE p.tenantId = :t AND p.clientId ="
                    + " :to",
                Long.class)
            .setParameter("t", tenantId)
            .setParameter("to", toId)
            .getSingleResult();
    if (keptHasProfile == 0) {
      em.createQuery(
              "UPDATE ClientAllergyProfile p SET p.clientId = :to"
                  + " WHERE p.tenantId = :t AND p.clientId = :from")
          .setParameter("t", tenantId)
          .setParameter("from", fromId)
          .setParameter("to", toId)
          .executeUpdate();
    }
    em.flush();
    em.clear();
    return new Moved(appts, invoices, records);
  }
}
