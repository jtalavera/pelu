package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * RSV-05: one verification code sent to someone who wants to book online. Only keyed hashes are
 * kept (code, phone, email): never the values themselves.
 */
@Entity
@Table(name = "booking_otp")
public class BookingOtp {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  /** {@code WHATSAPP} or {@code EMAIL}. */
  @Column(name = "channel", nullable = false, length = 16)
  private String channel;

  @Column(name = "phone_hash", nullable = false, length = 64)
  private String phoneHash;

  @Column(name = "email_hash", length = 64)
  private String emailHash;

  @Column(name = "code_hash", nullable = false, length = 64)
  private String codeHash;

  @Column(name = "attempts", nullable = false)
  private int attempts;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "expires_at", nullable = false)
  private Instant expiresAt;

  /** HMAC of the IP that asked for the code (abuse detection); never the IP itself. */
  @Column(name = "ip_hash", length = 64)
  private String ipHash;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "consumed_at")
  private Instant consumedAt;

  protected BookingOtp() {}

  public BookingOtp(
      Long tenantId,
      String channel,
      String phoneHash,
      String emailHash,
      String codeHash,
      Instant createdAt,
      Instant expiresAt) {
    this.tenantId = tenantId;
    this.channel = channel;
    this.phoneHash = phoneHash;
    this.emailHash = emailHash;
    this.codeHash = codeHash;
    this.createdAt = createdAt;
    this.expiresAt = expiresAt;
  }

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public String getChannel() {
    return channel;
  }

  public String getPhoneHash() {
    return phoneHash;
  }

  public String getEmailHash() {
    return emailHash;
  }

  public String getCodeHash() {
    return codeHash;
  }

  public int getAttempts() {
    return attempts;
  }

  public void registerFailedAttempt() {
    this.attempts++;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public Instant getExpiresAt() {
    return expiresAt;
  }

  public Instant getConsumedAt() {
    return consumedAt;
  }

  public String getIpHash() {
    return ipHash;
  }

  public void setIpHash(String ipHash) {
    this.ipHash = ipHash;
  }
}
