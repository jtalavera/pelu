package com.cursorpoc.backend.web.dto;

import java.util.List;

/** What can be offered online and who does what (RSV-02 criterios 3 y 4). */
public record BookingCatalogResponse(
    List<BookableService> services, List<BookableProfessional> professionals) {

  public record BookableService(
      long id, String name, String categoryName, int durationMinutes, boolean bookable) {}

  public record BookableProfessional(
      long id, String name, boolean bookable, List<Long> serviceIds, boolean hasSchedule) {}
}
