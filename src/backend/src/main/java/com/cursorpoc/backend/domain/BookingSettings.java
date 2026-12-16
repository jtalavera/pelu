package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * A salon's online booking settings (one row per tenant). A0 holds only the address and the switch.
 */
@Entity
@Table(name = "booking_settings")
public class BookingSettings {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @OneToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "tenant_id", nullable = false)
  private Tenant tenant;

  /**
   * The salon's public address, unique across the platform (enforced by a filtered unique index).
   */
  @Column(length = 40)
  private String slug;

  @Column(name = "accepting_bookings", nullable = false)
  private boolean acceptingBookings;

  @Column(name = "welcome_message", length = 300)
  private String welcomeMessage;

  @Column(name = "show_address", nullable = false)
  private boolean showAddress;

  @Column(name = "show_phone", nullable = false)
  private boolean showPhone;

  @Column(name = "min_notice_hours", nullable = false)
  private int minNoticeHours = 2;

  @Column(name = "horizon_days", nullable = false)
  private int horizonDays = 30;

  /** The gap between the times offered: 15, 30 or 60 minutes. */
  @Column(name = "step_minutes", nullable = false)
  private int stepMinutes = 30;

  @Column(name = "max_future_appointments", nullable = false)
  private int maxFutureAppointments = 3;

  /** Whether the client may leave the professional to the salon («Cualquiera», D6). */
  @Column(name = "allow_any_professional", nullable = false)
  private boolean allowAnyProfessional;

  /** Manual approval of online bookings (D3, the default) or automatic confirmation. */
  @Column(name = "require_approval", nullable = false)
  private boolean requireApproval = true;

  @Column(name = "approval_expiry_hours", nullable = false)
  private int approvalExpiryHours = 4;

  /** Hours before the turno up to which the client may cancel or reschedule by herself. */
  @Column(name = "cancel_deadline_hours", nullable = false)
  private int cancelDeadlineHours = 12;

  @Column(name = "cancel_policy_text", length = 500)
  private String cancelPolicyText;

  @Column(name = "notify_email", length = 320)
  private String notifyEmail;

  /** The WhatsApp switches: null = not chosen, the platform default applies. */
  @Column(name = "wa_booking_confirmations")
  private Boolean waBookingConfirmations;

  @Column(name = "wa_reminders")
  private Boolean waReminders;

  @Column(name = "wa_reply_buttons")
  private Boolean waReplyButtons;

  @Column(name = "wa_show_salon_phone")
  private Boolean waShowSalonPhone;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt;

  protected BookingSettings() {}

  public BookingSettings(Tenant tenant) {
    this.tenant = tenant;
    Instant now = Instant.now();
    this.createdAt = now;
    this.updatedAt = now;
  }

  public Long getId() {
    return id;
  }

  public Tenant getTenant() {
    return tenant;
  }

  public String getSlug() {
    return slug;
  }

  public void setSlug(String slug) {
    this.slug = slug;
    this.updatedAt = Instant.now();
  }

  public boolean isAcceptingBookings() {
    return acceptingBookings;
  }

  public void setAcceptingBookings(boolean acceptingBookings) {
    this.acceptingBookings = acceptingBookings;
    this.updatedAt = Instant.now();
  }

  public String getWelcomeMessage() {
    return welcomeMessage;
  }

  public void setWelcomeMessage(String v) {
    this.welcomeMessage = v;
    touch();
  }

  public boolean isShowAddress() {
    return showAddress;
  }

  public void setShowAddress(boolean v) {
    this.showAddress = v;
    touch();
  }

  public boolean isShowPhone() {
    return showPhone;
  }

  public void setShowPhone(boolean v) {
    this.showPhone = v;
    touch();
  }

  public int getMinNoticeHours() {
    return minNoticeHours;
  }

  public void setMinNoticeHours(int v) {
    this.minNoticeHours = v;
    touch();
  }

  public int getHorizonDays() {
    return horizonDays;
  }

  public void setHorizonDays(int v) {
    this.horizonDays = v;
    touch();
  }

  public int getStepMinutes() {
    return stepMinutes;
  }

  public void setStepMinutes(int v) {
    this.stepMinutes = v;
    touch();
  }

  public int getMaxFutureAppointments() {
    return maxFutureAppointments;
  }

  public void setMaxFutureAppointments(int v) {
    this.maxFutureAppointments = v;
    touch();
  }

  public boolean isAllowAnyProfessional() {
    return allowAnyProfessional;
  }

  public void setAllowAnyProfessional(boolean v) {
    this.allowAnyProfessional = v;
    touch();
  }

  public boolean isRequireApproval() {
    return requireApproval;
  }

  public void setRequireApproval(boolean v) {
    this.requireApproval = v;
    touch();
  }

  public int getApprovalExpiryHours() {
    return approvalExpiryHours;
  }

  public void setApprovalExpiryHours(int v) {
    this.approvalExpiryHours = v;
    touch();
  }

  public int getCancelDeadlineHours() {
    return cancelDeadlineHours;
  }

  public void setCancelDeadlineHours(int v) {
    this.cancelDeadlineHours = v;
    touch();
  }

  public String getCancelPolicyText() {
    return cancelPolicyText;
  }

  public void setCancelPolicyText(String v) {
    this.cancelPolicyText = v;
    touch();
  }

  public String getNotifyEmail() {
    return notifyEmail;
  }

  public void setNotifyEmail(String v) {
    this.notifyEmail = v;
    touch();
  }

  public Boolean getWaBookingConfirmations() {
    return waBookingConfirmations;
  }

  public void setWaBookingConfirmations(Boolean v) {
    this.waBookingConfirmations = v;
    touch();
  }

  public Boolean getWaReminders() {
    return waReminders;
  }

  public void setWaReminders(Boolean v) {
    this.waReminders = v;
    touch();
  }

  public Boolean getWaReplyButtons() {
    return waReplyButtons;
  }

  public void setWaReplyButtons(Boolean v) {
    this.waReplyButtons = v;
    touch();
  }

  public Boolean getWaShowSalonPhone() {
    return waShowSalonPhone;
  }

  public void setWaShowSalonPhone(Boolean v) {
    this.waShowSalonPhone = v;
    touch();
  }

  private void touch() {
    this.updatedAt = Instant.now();
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }
}
