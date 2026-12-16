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

/** One public booking request counted against a rate limit (never holds an IP in clear). */
@Entity
@Table(name = "booking_rate_events")
public class BookingRateEvent {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "scope", nullable = false, length = 16)
  private String scope;

  @Column(name = "key_hash", nullable = false, length = 64)
  private String keyHash;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  protected BookingRateEvent() {}

  public BookingRateEvent(String scope, String keyHash, Instant createdAt) {
    this.scope = scope;
    this.keyHash = keyHash;
    this.createdAt = createdAt;
  }

  public Long getId() {
    return id;
  }

  public String getScope() {
    return scope;
  }

  public String getKeyHash() {
    return keyHash;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }
}
