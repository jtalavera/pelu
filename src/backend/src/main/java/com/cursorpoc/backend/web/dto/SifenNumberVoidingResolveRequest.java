package com.cursorpoc.backend.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** HU-80: body of {@code POST /api/sifen/number-voiding/{id}/resolve}. */
public record SifenNumberVoidingResolveRequest(
    @NotBlank @Size(max = 30) String reasonCode,
    @NotBlank @Size(min = 10, max = 500) String detail) {}
