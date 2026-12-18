package com.cursorpoc.backend.web.dto;

import com.cursorpoc.backend.service.SharedDeviceService;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;

public record ProfessionalResponse(
    long id,
    String fullName,
    String phone,
    String email,
    String photoDataUrl,
    boolean active,
    List<Schedule> schedules,
    boolean hasPinSet,
    boolean systemAccessAllowed,
    boolean hasUserAccount,
    // Issue #38 (4)/(5): NO_ACCESS | INVITATION_SENT | INVITATION_EXPIRED | ACTIVE, plus what the
    // status line and the resend button need. All null in the professional-facing directory.
    String accessStatus,
    String accessLoginEmail,
    Instant invitationSentAt,
    Instant invitationExpiresAt,
    Instant resendAvailableAt,
    // HU-66: shared devices where her PIN login is locked right now (empty in the directory view).
    List<SharedDeviceService.PinLockResponse> pinLocks,
    // Optional nickname and what lists show (the nickname when set, otherwise the full name).
    String nickname,
    String displayName,
    // HU-79: the daily break (lunch…), null when she has none.
    DailyBreak dailyBreak) {
  public record Schedule(short dayOfWeek, LocalTime startTime, LocalTime endTime) {}

  public record DailyBreak(
      LocalTime startTime, LocalTime endTime, String label, List<Short> days) {}
}
