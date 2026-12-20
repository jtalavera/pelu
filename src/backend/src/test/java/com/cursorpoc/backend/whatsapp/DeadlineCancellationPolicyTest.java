package com.cursorpoc.backend.whatsapp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/** RSV-02 criterio 8: the salon's own deadline decides whether a client may still cancel. */
class DeadlineCancellationPolicyTest {

  private static final Instant NOW = Instant.parse("2031-03-05T12:00:00Z");
  private final BookingSettingsRepository repo = mock(BookingSettingsRepository.class);

  private static Appointment startingIn(Duration d) {
    Tenant t = new Tenant();
    t.setId(7L);
    Appointment a = new Appointment();
    a.setTenant(t);
    a.setStartAt(NOW.plus(d));
    return a;
  }

  private static BookingSettings withDeadline(int hours) {
    BookingSettings s = new BookingSettings(null);
    s.setCancelDeadlineHours(hours);
    return s;
  }

  @Test
  void theSalonsDeadlineAppliesAndItsBoundaryIsInclusive() {
    when(repo.findByTenantId(7L)).thenReturn(Optional.of(withDeadline(12)));
    var policy = new DeadlineCancellationPolicy(repo, 0);

    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofHours(13)), NOW)).isTrue();
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofHours(12)), NOW)).isTrue();
    assertThat(
            policy.allowsClientCancellation(startingIn(Duration.ofHours(12).minusMinutes(1)), NOW))
        .isFalse();
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofHours(-1)), NOW)).isFalse();
  }

  @Test
  void aSalonWithoutSettingsUsesThePlatformDeadline() {
    when(repo.findByTenantId(anyLong())).thenReturn(Optional.empty());
    var policy = new DeadlineCancellationPolicy(repo, 2);

    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofHours(3)), NOW)).isTrue();
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofHours(1)), NOW)).isFalse();
  }

  @Test
  void aZeroDeadlineLetsHerCancelUntilItStarts() {
    when(repo.findByTenantId(7L)).thenReturn(Optional.of(withDeadline(0)));
    var policy = new DeadlineCancellationPolicy(repo, 12);
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofMinutes(1)), NOW)).isTrue();
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ZERO), NOW)).isTrue();
    assertThat(policy.allowsClientCancellation(startingIn(Duration.ofMinutes(-1)), NOW)).isFalse();
  }

  @Test
  void theDeadlineInstantIsTheStartMinusTheSalonsHours() {
    when(repo.findByTenantId(7L)).thenReturn(Optional.of(withDeadline(12)));
    var policy = new DeadlineCancellationPolicy(repo, 0);
    Appointment a = startingIn(Duration.ofHours(30));

    assertThat(policy.clientCancellationDeadline(a)).isEqualTo(NOW.plus(Duration.ofHours(18)));
    // the very instant it prints is still inside the deadline, one minute later is not
    assertThat(policy.allowsClientCancellation(a, policy.clientCancellationDeadline(a))).isTrue();
    assertThat(
            policy.allowsClientCancellation(
                a, policy.clientCancellationDeadline(a).plus(Duration.ofMinutes(1))))
        .isFalse();
  }

  @Test
  void aSalonWithoutSettingsPrintsThePlatformDeadline() {
    when(repo.findByTenantId(anyLong())).thenReturn(Optional.empty());
    var policy = new DeadlineCancellationPolicy(repo, 2);

    assertThat(policy.clientCancellationDeadline(startingIn(Duration.ofHours(5))))
        .isEqualTo(NOW.plus(Duration.ofHours(3)));
  }
}
