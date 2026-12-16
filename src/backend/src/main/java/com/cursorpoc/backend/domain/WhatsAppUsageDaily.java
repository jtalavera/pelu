package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.LocalDate;

/** HU-WAP-08 (criterio 1): messages SENT by a salon on a day (salon time) for one purpose. */
@Entity
@Table(
    name = "whatsapp_usage_daily",
    uniqueConstraints =
        @UniqueConstraint(
            name = "ux_whatsapp_usage_daily",
            columnNames = {"tenant_id", "usage_date", "purpose"}))
public class WhatsAppUsageDaily {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  @Column(name = "usage_date", nullable = false)
  private LocalDate usageDate;

  @Column(name = "purpose", nullable = false, length = 32)
  private String purpose;

  @Column(name = "messages", nullable = false)
  private int messages;

  protected WhatsAppUsageDaily() {}

  public WhatsAppUsageDaily(Long tenantId, LocalDate usageDate, String purpose) {
    this.tenantId = tenantId;
    this.usageDate = usageDate;
    this.purpose = purpose;
  }

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public LocalDate getUsageDate() {
    return usageDate;
  }

  public String getPurpose() {
    return purpose;
  }

  public int getMessages() {
    return messages;
  }
}
