package com.cursorpoc.backend.web.dto;

/**
 * What the administrator can change in «Reservas online» (RSV-02). Every field is optional: a
 * {@code null} leaves it as it is. For the free texts, an empty string clears them.
 *
 * <p>{@code slug} is not the salon's to change (RSV-02e): sending it is refused with 403 {@code
 * BOOKING_SLUG_PLATFORM_ONLY}. The Platform Admin sets the address with {@code PUT
 * /api/platform/tenants/{id}/booking-address}.
 */
public record BookingSettingsRequest(
    String slug,
    Boolean acceptingBookings,
    String welcomeMessage,
    Boolean showAddress,
    Boolean showPhone,
    Integer minNoticeHours,
    Integer horizonDays,
    Integer stepMinutes,
    Integer maxFutureAppointments,
    Boolean allowAnyProfessional,
    Boolean requireApproval,
    Integer approvalExpiryHours,
    Integer cancelDeadlineHours,
    String cancelPolicyText,
    String notifyEmail,
    Boolean waBookingConfirmations,
    Boolean waReminders,
    Boolean waReplyButtons,
    Boolean waShowSalonPhone) {}
