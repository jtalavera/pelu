package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * HU-112: a pair of fichas the salon marked «No es la misma persona». The pair is stored ordered
 * ({@code clientLowId < clientHighId}) and is never suggested as a duplicate again.
 */
@Entity
@Table(name = "client_duplicate_dismissals")
public class ClientDuplicateDismissal {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  @Column(name = "client_low_id", nullable = false)
  private Long clientLowId;

  @Column(name = "client_high_id", nullable = false)
  private Long clientHighId;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "dismissed_at", nullable = false)
  private Instant dismissedAt = Instant.now();

  @Column(name = "dismissed_by_email", length = 320)
  private String dismissedByEmail;

  public ClientDuplicateDismissal() {}

  public ClientDuplicateDismissal(Long tenantId, long a, long b, String byEmail) {
    this.tenantId = tenantId;
    this.clientLowId = Math.min(a, b);
    this.clientHighId = Math.max(a, b);
    this.dismissedByEmail = byEmail;
  }

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public Long getClientLowId() {
    return clientLowId;
  }

  public Long getClientHighId() {
    return clientHighId;
  }

  public Instant getDismissedAt() {
    return dismissedAt;
  }

  public String getDismissedByEmail() {
    return dismissedByEmail;
  }
}
