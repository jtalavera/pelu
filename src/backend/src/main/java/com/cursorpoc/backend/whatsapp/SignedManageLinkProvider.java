package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.booking.ManageLinks;
import java.util.Optional;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * RSV-06: the real link of a turno ({@code <slug>/turno/<token>}), for the real provider. It exists
 * when the salon has a public address and the server has the booking secret; otherwise there is no
 * link and the notices go by email, as before.
 */
@Component
@ConditionalOnProperty(
    name = "app.femme.whatsapp.provider",
    havingValue = WhatsAppSettings.PROVIDER_META,
    matchIfMissing = true)
public class SignedManageLinkProvider implements ManageLinkProvider {

  private final ManageLinks links;

  public SignedManageLinkProvider(ManageLinks links) {
    this.links = links;
  }

  @Override
  public Optional<String> linkSuffix(long tenantId, long appointmentId) {
    return links.linkSuffix(tenantId, appointmentId);
  }

  @Override
  public boolean isAvailable() {
    return links.isAvailable();
  }
}
