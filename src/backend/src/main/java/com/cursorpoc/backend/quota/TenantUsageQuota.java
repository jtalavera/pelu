package com.cursorpoc.backend.quota;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A salon's own monthly quotas; a {@code null} value falls back to the platform default. */
@Entity
@Table(name = "tenant_usage_quota")
public class TenantUsageQuota {

  @Id
  @Column(name = "tenant_id")
  private Long tenantId;

  @Column(name = "whatsapp_monthly_limit")
  private Integer whatsappMonthlyLimit;

  @Column(name = "invoices_monthly_limit")
  private Integer invoicesMonthlyLimit;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt = Instant.now();

  protected TenantUsageQuota() {}

  public TenantUsageQuota(Long tenantId) {
    this.tenantId = tenantId;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public Integer getWhatsappMonthlyLimit() {
    return whatsappMonthlyLimit;
  }

  public void setWhatsappMonthlyLimit(Integer v) {
    this.whatsappMonthlyLimit = v;
    this.updatedAt = Instant.now();
  }

  public Integer getInvoicesMonthlyLimit() {
    return invoicesMonthlyLimit;
  }

  public void setInvoicesMonthlyLimit(Integer v) {
    this.invoicesMonthlyLimit = v;
    this.updatedAt = Instant.now();
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }
}
