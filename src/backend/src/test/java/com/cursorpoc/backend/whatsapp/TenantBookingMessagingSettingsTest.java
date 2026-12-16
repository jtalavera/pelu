package com.cursorpoc.backend.whatsapp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/**
 * RSV-02 criterio 11: a test override wins, then what the salon saved, then the platform default (a
 * salon that never touched the screen has nulls and gets the default).
 */
class TenantBookingMessagingSettingsTest {

  private final BookingSettingsRepository repo = mock(BookingSettingsRepository.class);

  private TenantBookingMessagingSettings settings(PropertyBookingMessagingSettings defaults) {
    return new TenantBookingMessagingSettings(repo, defaults);
  }

  private static BookingSettings row(
      Boolean confirm, Boolean reminders, Boolean buttons, Boolean phone) {
    BookingSettings s = new BookingSettings(null);
    s.setWaBookingConfirmations(confirm);
    s.setWaReminders(reminders);
    s.setWaReplyButtons(buttons);
    s.setWaShowSalonPhone(phone);
    return s;
  }

  @Test
  void withNoRowOrNothingChosen_thePlatformDefaultApplies() {
    when(repo.findByTenantId(anyLong())).thenReturn(Optional.empty());
    var off = settings(new PropertyBookingMessagingSettings(false, false, false));
    assertThat(off.bookingNoticesEnabled(1)).isFalse();
    assertThat(off.remindersEnabled(1)).isFalse();
    assertThat(off.buttonRepliesEnabled(1)).isFalse();
    assertThat(off.showSalonPhone(1)).isFalse();

    when(repo.findByTenantId(anyLong())).thenReturn(Optional.of(row(null, null, null, null)));
    var on = settings(new PropertyBookingMessagingSettings(true, true, true));
    assertThat(on.bookingNoticesEnabled(1)).isTrue();
    assertThat(on.remindersEnabled(1)).isTrue();
    assertThat(on.buttonRepliesEnabled(1)).isTrue();
  }

  @Test
  void whatTheSalonSavedBeatsTheDefault_inBothDirections() {
    when(repo.findByTenantId(1L)).thenReturn(Optional.of(row(true, false, true, true)));
    var s = settings(new PropertyBookingMessagingSettings(false, true, false));

    assertThat(s.bookingNoticesEnabled(1)).isTrue(); // default off, salon on
    assertThat(s.remindersEnabled(1)).isFalse(); // default on, salon off
    assertThat(s.buttonRepliesEnabled(1)).isTrue();
    assertThat(s.showSalonPhone(1)).isTrue();
  }

  @Test
  void aTestOverrideBeatsWhatWasSaved() {
    when(repo.findByTenantId(1L)).thenReturn(Optional.of(row(false, false, false, null)));
    var defaults = new PropertyBookingMessagingSettings(false, false, false);
    defaults.override(1L, true);
    defaults.overrideReminders(1L, true);
    defaults.overrideButtonReplies(1L, true);
    var s = settings(defaults);

    assertThat(s.bookingNoticesEnabled(1)).isTrue();
    assertThat(s.remindersEnabled(1)).isTrue();
    assertThat(s.buttonRepliesEnabled(1)).isTrue();
    assertThat(s.bookingNoticesEnabled(2)).isFalse(); // another salon is not affected
  }
}
