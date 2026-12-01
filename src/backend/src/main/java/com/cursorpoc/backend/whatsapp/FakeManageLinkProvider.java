package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.booking.ManageLinks;
import java.util.Optional;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * e2e/test provider (provider {@code fake}): the REAL signed link when the salon has a public
 * address (so the pages that open it can be tested), and a made-up one when it has none (the old
 * channel tests never configured a booking page). The support controller can take it away.
 */
@Component
@ConditionalOnProperty(
    name = "app.femme.whatsapp.provider",
    havingValue = WhatsAppSettings.PROVIDER_FAKE)
public class FakeManageLinkProvider implements ManageLinkProvider {

  private final ManageLinks links;
  private volatile boolean available = true;

  public FakeManageLinkProvider(ManageLinks links) {
    this.links = links;
  }

  @Override
  public Optional<String> linkSuffix(long tenantId, long appointmentId) {
    if (!available) {
      return Optional.empty();
    }
    Optional<String> signed = links.linkSuffix(tenantId, appointmentId);
    return signed.isPresent() ? signed : Optional.of("bella/turno/t" + appointmentId);
  }

  @Override
  public boolean isAvailable() {
    return available;
  }

  public void setAvailable(boolean available) {
    this.available = available;
  }
}
