package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * HU-WAP-08: the platform's own switches and limits for the shared WhatsApp number — a single row
 * ({@code id = 1}). Changing it takes effect at once, without a deploy.
 */
@Entity
@Table(name = "whatsapp_platform_config")
public class WhatsAppPlatformConfig {

  public static final int ID = 1;

  @Id private Integer id = ID;

  @Column(name = "emergency_off", nullable = false)
  private boolean emergencyOff;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "emergency_off_at")
  private Instant emergencyOffAt;

  @Column(name = "otp_per_salon_per_day", nullable = false)
  private int otpPerSalonPerDay = 100;

  @Column(name = "otp_global_per_day", nullable = false)
  private int otpGlobalPerDay = 1000;

  @Column(name = "messages_global_per_day", nullable = false)
  private int messagesGlobalPerDay = 10000;

  @Column(name = "reminders_alert_per_salon_day", nullable = false)
  private int remindersAlertPerSalonDay = 300;

  @Column(name = "abuse_phones_per_ip_per_hour", nullable = false)
  private int abusePhonesPerIpPerHour = 8;

  @Column(name = "abuse_phones_per_salon_per_hour", nullable = false)
  private int abusePhonesPerSalonPerHour = 30;

  @Column(name = "failure_rate_min_messages", nullable = false)
  private int failureRateMinMessages = 20;

  @Column(name = "failure_rate_percent", nullable = false)
  private int failureRatePercent = 30;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at", nullable = false)
  private Instant updatedAt = Instant.now();

  public boolean isEmergencyOff() {
    return emergencyOff;
  }

  public void setEmergencyOff(boolean emergencyOff) {
    this.emergencyOff = emergencyOff;
    this.emergencyOffAt = emergencyOff ? Instant.now() : null;
  }

  public Instant getEmergencyOffAt() {
    return emergencyOffAt;
  }

  public int getOtpPerSalonPerDay() {
    return otpPerSalonPerDay;
  }

  public void setOtpPerSalonPerDay(int v) {
    this.otpPerSalonPerDay = v;
  }

  public int getOtpGlobalPerDay() {
    return otpGlobalPerDay;
  }

  public void setOtpGlobalPerDay(int v) {
    this.otpGlobalPerDay = v;
  }

  public int getMessagesGlobalPerDay() {
    return messagesGlobalPerDay;
  }

  public void setMessagesGlobalPerDay(int v) {
    this.messagesGlobalPerDay = v;
  }

  public int getRemindersAlertPerSalonDay() {
    return remindersAlertPerSalonDay;
  }

  public void setRemindersAlertPerSalonDay(int v) {
    this.remindersAlertPerSalonDay = v;
  }

  public int getAbusePhonesPerIpPerHour() {
    return abusePhonesPerIpPerHour;
  }

  public void setAbusePhonesPerIpPerHour(int v) {
    this.abusePhonesPerIpPerHour = v;
  }

  public int getAbusePhonesPerSalonPerHour() {
    return abusePhonesPerSalonPerHour;
  }

  public void setAbusePhonesPerSalonPerHour(int v) {
    this.abusePhonesPerSalonPerHour = v;
  }

  public int getFailureRateMinMessages() {
    return failureRateMinMessages;
  }

  public void setFailureRateMinMessages(int v) {
    this.failureRateMinMessages = v;
  }

  public int getFailureRatePercent() {
    return failureRatePercent;
  }

  public void setFailureRatePercent(int v) {
    this.failureRatePercent = v;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }

  public void touch() {
    this.updatedAt = Instant.now();
  }
}
