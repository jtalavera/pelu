package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * HU-FTE-01: the technical record of one visit — one per (ficha, service, professional). It belongs
 * to the VISIT, not to the client (no {@code client_id}: the client of an open ficha can change, so
 * the history is read through {@code service_records.client_id}). It never holds amounts (RT-10).
 */
@Entity
@Table(
    name = "technical_entries",
    uniqueConstraints =
        @UniqueConstraint(
            name = "ux_technical_entries_key",
            columnNames = {"service_record_id", "salon_service_id", "professional_id"}))
public class TechnicalEntry {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  @Column(name = "service_record_id", nullable = false)
  private Long serviceRecordId;

  @Column(name = "salon_service_id", nullable = false)
  private Long salonServiceId;

  @Column(name = "professional_id", nullable = false)
  private Long professionalId;

  @Column(name = "template", nullable = false, length = 16)
  private String template;

  @Column(name = "schema_version", nullable = false)
  private int schemaVersion = 1;

  @Column(name = "values_json", nullable = false, columnDefinition = "NVARCHAR(MAX)")
  private String valuesJson;

  @Column(name = "based_on_entry_id")
  private Long basedOnEntryId;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "created_by_user_id")
  private Long createdByUserId;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  @Column(name = "updated_by_user_id")
  private Long updatedByUserId;

  protected TechnicalEntry() {}

  public TechnicalEntry(
      Long tenantId, Long serviceRecordId, Long salonServiceId, Long professionalId) {
    this.tenantId = tenantId;
    this.serviceRecordId = serviceRecordId;
    this.salonServiceId = salonServiceId;
    this.professionalId = professionalId;
  }

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public Long getServiceRecordId() {
    return serviceRecordId;
  }

  public Long getSalonServiceId() {
    return salonServiceId;
  }

  public Long getProfessionalId() {
    return professionalId;
  }

  public String getTemplate() {
    return template;
  }

  public void setTemplate(String template) {
    this.template = template;
  }

  public int getSchemaVersion() {
    return schemaVersion;
  }

  public void setSchemaVersion(int schemaVersion) {
    this.schemaVersion = schemaVersion;
  }

  public String getValuesJson() {
    return valuesJson;
  }

  public void setValuesJson(String valuesJson) {
    this.valuesJson = valuesJson;
  }

  public Long getBasedOnEntryId() {
    return basedOnEntryId;
  }

  public void setBasedOnEntryId(Long basedOnEntryId) {
    this.basedOnEntryId = basedOnEntryId;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(Instant createdAt) {
    this.createdAt = createdAt;
  }

  public Long getCreatedByUserId() {
    return createdByUserId;
  }

  public void setCreatedByUserId(Long createdByUserId) {
    this.createdByUserId = createdByUserId;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }

  public void setUpdatedAt(Instant updatedAt) {
    this.updatedAt = updatedAt;
  }

  public Long getUpdatedByUserId() {
    return updatedByUserId;
  }

  public void setUpdatedByUserId(Long updatedByUserId) {
    this.updatedByUserId = updatedByUserId;
  }
}
