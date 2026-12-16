package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * RSV-10 criterios 3 y 4: the known origins, how they map to the client's channel, the rest is
 * ignored.
 */
class BookingOriginTest {

  @Test
  void everyKnownKeyParses_whateverTheCaseOrSpaces() {
    for (String key :
        new String[] {"instagram", "facebook", "tiktok", "google", "local", "whatsapp"}) {
      assertThat(BookingOrigin.parse(key)).map(BookingOrigin::key).contains(key);
      assertThat(BookingOrigin.parse("  " + key.toUpperCase() + " ")).isPresent();
    }
  }

  @Test
  void missingOrUnknownValuesAreIgnored() {
    for (String raw :
        new String[] {
          null, "", "  ", "tiktok.evil", "<script>", "x".repeat(300), "insta", "OTRO", "direct"
        }) {
      assertThat(BookingOrigin.parse(raw)).as(String.valueOf(raw)).isEmpty();
    }
  }

  @Test
  void theClientChannelFollowsTheSpec() {
    assertThat(BookingOrigin.INSTAGRAM.clientChannel()).isEqualTo("INSTAGRAM");
    assertThat(BookingOrigin.FACEBOOK.clientChannel()).isEqualTo("FACEBOOK");
    assertThat(BookingOrigin.TIKTOK.clientChannel()).isEqualTo("TIKTOK");
    assertThat(BookingOrigin.GOOGLE.clientChannel()).isEqualTo("GOOGLE");
    assertThat(BookingOrigin.LOCAL.clientChannel()).isEqualTo("PASO_POR_EL_LOCAL");
    assertThat(BookingOrigin.WHATSAPP.clientChannel()).isEqualTo("OTRO");
    assertThat(BookingOrigin.WHATSAPP.clientChannelOther()).isEqualTo("WhatsApp");
    assertThat(BookingOrigin.INSTAGRAM.clientChannelOther()).isNull();
  }
}
