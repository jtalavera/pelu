package com.cursorpoc.backend.booking;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** {@code 409 SLOT_NO_LONGER_AVAILABLE}: the time was taken; carries the closest free ones. */
public class SlotNoLongerAvailableException extends ResponseStatusException {

  private final transient List<PublicBookingDtos.SlotItem> alternatives;

  public SlotNoLongerAvailableException(List<PublicBookingDtos.SlotItem> alternatives) {
    super(HttpStatus.CONFLICT, "SLOT_NO_LONGER_AVAILABLE");
    this.alternatives = List.copyOf(alternatives);
  }

  public List<PublicBookingDtos.SlotItem> alternatives() {
    return alternatives;
  }
}
