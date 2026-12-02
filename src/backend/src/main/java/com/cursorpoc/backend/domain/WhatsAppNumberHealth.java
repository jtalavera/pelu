package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** HU-WAP-08 (criterio 4): what Meta last told us about the number's quality and sending limit. */
@Entity
@Table(name = "whatsapp_number_health")
public class WhatsAppNumberHealth {

  public static final int ID = 1;

  @Id private Integer id = ID;

  /** {@code GREEN}, {@code YELLOW}, {@code RED} or {@code UNKNOWN}. */
  @Column(name = "quality", nullable = false, length = 16)
  private String quality = "UNKNOWN";

  /** Meta's messaging tier, e.g. {@code TIER_1K}. */
  @Column(name = "messaging_limit", length = 32)
  private String messagingLimit;

  @Column(name = "last_event", length = 64)
  private String lastEvent;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "updated_at")
  private Instant updatedAt;

  public String getQuality() {
    return quality;
  }

  public void setQuality(String quality) {
    this.quality = quality;
  }

  public String getMessagingLimit() {
    return messagingLimit;
  }

  public void setMessagingLimit(String messagingLimit) {
    this.messagingLimit = messagingLimit;
  }

  public String getLastEvent() {
    return lastEvent;
  }

  public void setLastEvent(String lastEvent) {
    this.lastEvent = lastEvent;
  }

  public Instant getUpdatedAt() {
    return updatedAt;
  }

  public void setUpdatedAt(Instant updatedAt) {
    this.updatedAt = updatedAt;
  }
}
