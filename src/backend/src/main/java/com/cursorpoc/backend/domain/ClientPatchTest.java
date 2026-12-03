package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * HU-FTE-06: a patch test of a client (health data, RT-08). Append-only: a mistake is marked
 * «cargado por error» with a reason, never deleted.
 */
@Entity
@Table(name = "client_patch_tests")
public class ClientPatchTest {

  public static final String NEGATIVE = "NEGATIVE";
  public static final String POSITIVE = "POSITIVE";
  public static final String PENDING = "PENDING";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  @Column(name = "client_id", nullable = false)
  private Long clientId;

  @Column(name = "performed_on", nullable = false)
  private LocalDate performedOn;

  @Column(nullable = false, length = 120)
  private String product;

  @Column(nullable = false, length = 10)
  private String result;

  @Column(length = 500)
  private String notes;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "created_at", nullable = false)
  private Instant createdAt = Instant.now();

  @Column(name = "created_by_user_id")
  private Long createdByUserId;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "voided_at")
  private Instant voidedAt;

  @Column(name = "voided_by_user_id")
  private Long voidedByUserId;

  @Column(name = "void_reason", length = 300)
  private String voidReason;

  protected ClientPatchTest() {}

  public ClientPatchTest(
      Long tenantId,
      Long clientId,
      LocalDate performedOn,
      String product,
      String result,
      String notes,
      Long createdByUserId) {
    this.tenantId = tenantId;
    this.clientId = clientId;
    this.performedOn = performedOn;
    this.product = product;
    this.result = result;
    this.notes = notes;
    this.createdByUserId = createdByUserId;
  }

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public Long getClientId() {
    return clientId;
  }

  public LocalDate getPerformedOn() {
    return performedOn;
  }

  public String getProduct() {
    return product;
  }

  public String getResult() {
    return result;
  }

  public String getNotes() {
    return notes;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Long getCreatedByUserId() {
    return createdByUserId;
  }

  public boolean isVoided() {
    return voidedAt != null;
  }

  public Instant getVoidedAt() {
    return voidedAt;
  }

  public String getVoidReason() {
    return voidReason;
  }

  public void markAsMistake(String reason, Long userId) {
    this.voidedAt = Instant.now();
    this.voidedByUserId = userId;
    this.voidReason = reason;
  }
}
