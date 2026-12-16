package com.cursorpoc.backend.quota;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * The platform-wide default monthly quota of every salon — a single row ({@code id = 1}). 0 means
 * "no quota". A salon can override it ({@link TenantUsageQuota}).
 */
@Entity
@Table(name = "usage_quota_config")
public class UsageQuotaConfig {

  public static final int ID = 1;

  @Id private Integer id = ID;

  @Column(name = "whatsapp_monthly_per_salon", nullable = false)
  private int whatsappMonthlyPerSalon = 500;

  @Column(name = "invoices_monthly_per_salon", nullable = false)
  private int invoicesMonthlyPerSalon;

  @Column(name = "warn_percent", nullable = false)
  private int warnPercent = 80;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt = Instant.now();

  public void touch() {
    this.updatedAt = Instant.now();
  }

  public Integer getId() {
    return id;
  }

  public int getWhatsappMonthlyPerSalon() {
    return whatsappMonthlyPerSalon;
  }

  public void setWhatsappMonthlyPerSalon(int v) {
    this.whatsappMonthlyPerSalon = v;
  }

  public int getInvoicesMonthlyPerSalon() {
    return invoicesMonthlyPerSalon;
  }

  public void setInvoicesMonthlyPerSalon(int v) {
    this.invoicesMonthlyPerSalon = v;
  }

  public int getWarnPercent() {
    return warnPercent;
  }

  public void setWarnPercent(int v) {
    this.warnPercent = v;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }
}
