package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** HU-FTE-01 criterio 8: a salon's own switch for the technical record (one row per salon). */
@Entity
@Table(name = "technical_settings")
public class TechnicalSettings {

  @Id
  @Column(name = "tenant_id")
  private Long tenantId;

  /** «Avisar si falta el registro técnico antes de cobrar»: off by default, never blocks. */
  @Column(name = "warn_before_charge", nullable = false)
  private boolean warnBeforeCharge;

  /** HU-FTE-06: months a patch test stays valid (6 by default). */
  @Column(name = "patch_validity_months", nullable = false)
  private int patchValidityMonths = 6;

  /** HU-FTE-06: refuse services that need a test while the latest test is positive. */
  @Column(name = "block_on_positive_patch", nullable = false)
  private boolean blockOnPositivePatch;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt = Instant.now();

  protected TechnicalSettings() {}

  public TechnicalSettings(Long tenantId) {
    this.tenantId = tenantId;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public boolean isWarnBeforeCharge() {
    return warnBeforeCharge;
  }

  public void setWarnBeforeCharge(boolean warnBeforeCharge) {
    this.warnBeforeCharge = warnBeforeCharge;
    this.updatedAt = Instant.now();
  }

  public int getPatchValidityMonths() {
    return patchValidityMonths;
  }

  public void setPatchValidityMonths(int patchValidityMonths) {
    this.patchValidityMonths = patchValidityMonths;
    this.updatedAt = Instant.now();
  }

  public boolean isBlockOnPositivePatch() {
    return blockOnPositivePatch;
  }

  public void setBlockOnPositivePatch(boolean blockOnPositivePatch) {
    this.blockOnPositivePatch = blockOnPositivePatch;
    this.updatedAt = Instant.now();
  }
}
