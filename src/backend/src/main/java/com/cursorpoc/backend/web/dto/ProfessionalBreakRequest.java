package com.cursorpoc.backend.web.dto;

import java.time.LocalTime;
import java.util.List;

/** HU-79: {@code enabled=false} removes the break; otherwise the other fields are required. */
public record ProfessionalBreakRequest(
    boolean enabled, LocalTime startTime, LocalTime endTime, String label, List<Short> days) {}
