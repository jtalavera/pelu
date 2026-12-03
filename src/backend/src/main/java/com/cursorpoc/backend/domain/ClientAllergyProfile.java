package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** HU-FTE-06: a client's allergies and sensitivities (health data, RT-08). One row per client. */
@Entity
@Table(name = "client_allergy_profile")
public class ClientAllergyProfile {

  @Id
  @Column(name = "client_id")
  private Long clientId;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  /** Comma-separated codes of the quick list (PPD, AMMONIA, LATEX, ACRYLIC, FRAGRANCE, OTHER). */
  @Column(nullable = false, length = 200)
  private String allergens = "";

  @Column(length = 500)
  private String notes;

  @Column(name = "surveyed_on")
  private LocalDate surveyedOn;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt = Instant.now();

  @Column(name = "updated_by_user_id")
  private Long updatedByUserId;

  protected ClientAllergyProfile() {}

  public ClientAllergyProfile(Long tenantId, Long clientId) {
    this.tenantId = tenantId;
    this.clientId = clientId;
  }

  public Long getClientId() {
    return clientId;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public String getAllergens() {
    return allergens;
  }

  public String getNotes() {
    return notes;
  }

  public LocalDate getSurveyedOn() {
    return surveyedOn;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }

  public Long getUpdatedByUserId() {
    return updatedByUserId;
  }

  public void update(String allergens, String notes, LocalDate surveyedOn, Long userId) {
    this.allergens = allergens;
    this.notes = notes;
    this.surveyedOn = surveyedOn;
    this.updatedAt = Instant.now();
    this.updatedByUserId = userId;
  }
}
