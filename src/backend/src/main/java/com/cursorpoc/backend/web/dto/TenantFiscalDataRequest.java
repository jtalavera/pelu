package com.cursorpoc.backend.web.dto;

/**
 * HU-83: the fiscal data the platform saves for a salon ({@code PUT
 * /api/platform/tenants/{id}/fiscal-data}). A full replace of these fields; {@code reason} is an
 * optional note kept in the audit trail.
 */
public record TenantFiscalDataRequest(
    String ruc,
    String taxpayerType,
    String economicActivityCode,
    String economicActivityDescription,
    String sifenDepartmentCode,
    String sifenDepartmentName,
    String sifenCityCode,
    String sifenCityName,
    String reason) {}
