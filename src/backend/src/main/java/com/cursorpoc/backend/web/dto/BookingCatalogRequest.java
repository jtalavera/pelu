package com.cursorpoc.backend.web.dto;

import java.util.List;

/**
 * Replaces what is bookable: {@code serviceIds} are the bookable services and {@code professionals}
 * the bookable professionals with the services each one does. Whatever is not listed is not
 * bookable.
 */
public record BookingCatalogRequest(List<Long> serviceIds, List<ProfessionalEntry> professionals) {

  public record ProfessionalEntry(long id, boolean bookable, List<Long> serviceIds) {}
}
