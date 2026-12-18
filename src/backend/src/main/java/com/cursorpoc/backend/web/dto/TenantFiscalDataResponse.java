package com.cursorpoc.backend.web.dto;

import java.time.Instant;
import java.util.Objects;

/**
 * HU-83: a salon's fiscal data as the platform sees it, with who changed it last (from the audit
 * trail; null when it was never changed from the platform).
 */
public record TenantFiscalDataResponse(
    String ruc,
    String taxpayerType,
    String economicActivityCode,
    String economicActivityDescription,
    String sifenDepartmentCode,
    String sifenDepartmentName,
    String sifenCityCode,
    String sifenCityName,
    Instant lastChangedAt,
    String lastChangedBy) {

  public TenantFiscalDataResponse withLastChange(Instant at, String by) {
    return new TenantFiscalDataResponse(
        ruc,
        taxpayerType,
        economicActivityCode,
        economicActivityDescription,
        sifenDepartmentCode,
        sifenDepartmentName,
        sifenCityCode,
        sifenCityName,
        at,
        by);
  }

  /** Same fiscal values, whatever the "last change" says. */
  public boolean sameFiscalDataAs(TenantFiscalDataResponse other) {
    return Objects.equals(ruc, other.ruc)
        && Objects.equals(taxpayerType, other.taxpayerType)
        && Objects.equals(economicActivityCode, other.economicActivityCode)
        && Objects.equals(economicActivityDescription, other.economicActivityDescription)
        && Objects.equals(sifenDepartmentCode, other.sifenDepartmentCode)
        && Objects.equals(sifenDepartmentName, other.sifenDepartmentName)
        && Objects.equals(sifenCityCode, other.sifenCityCode)
        && Objects.equals(sifenCityName, other.sifenCityName);
  }
}
