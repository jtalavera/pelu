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
 * HU-106: one attempt to email a client (a reminder, an online-booking notice, an invoice). Holds
 * who it went to, why, when and how it ended — never the body. WhatsApp notices live in {@link
 * WhatsAppMessage}; the «Avisos enviados» screen joins both. Plain ids instead of relations: the
 * log must not depend on (or block the deletion of) the rows it describes, and it is itself deleted
 * after 90 days.
 */
@Entity
@Table(name = "client_notice_log")
public class ClientNoticeLog {

  public static final String SENT = "SENT";

  /** The e-mail channel is switched off (dev / e2e): nothing left the server, only the log line. */
  public static final String NOT_SENT = "NOT_SENT";

  public static final String FAILED = "FAILED";

  public static final String PURPOSE_REMINDER = "REMINDER";
  public static final String PURPOSE_BOOKING = "BOOKING";
  public static final String PURPOSE_INVOICE = "INVOICE";
  public static final String PURPOSE_INVOICE_CANCELLATION = "INVOICE_CANCELLATION";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "tenant_id", nullable = false)
  private Long tenantId;

  @Column(nullable = false, length = 32)
  private String purpose;

  @Column(nullable = false, length = 320)
  private String recipient;

  @Column(length = 300)
  private String subject;

  @Column(nullable = false, length = 16)
  private String status;

  @Column(name = "error_code", length = 64)
  private String errorCode;

  @Column(name = "client_id")
  private Long clientId;

  @Column(name = "appointment_id")
  private Long appointmentId;

  @Column(name = "invoice_id")
  private Long invoiceId;

  @Column(name = "created_at", nullable = false)
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  private Instant createdAt;

  public Long getId() {
    return id;
  }

  public Long getTenantId() {
    return tenantId;
  }

  public void setTenantId(Long tenantId) {
    this.tenantId = tenantId;
  }

  public String getPurpose() {
    return purpose;
  }

  public void setPurpose(String purpose) {
    this.purpose = purpose;
  }

  public String getRecipient() {
    return recipient;
  }

  public void setRecipient(String recipient) {
    this.recipient = recipient;
  }

  public String getSubject() {
    return subject;
  }

  public void setSubject(String subject) {
    this.subject = subject;
  }

  public String getStatus() {
    return status;
  }

  public void setStatus(String status) {
    this.status = status;
  }

  public String getErrorCode() {
    return errorCode;
  }

  public void setErrorCode(String errorCode) {
    this.errorCode = errorCode;
  }

  public Long getClientId() {
    return clientId;
  }

  public void setClientId(Long clientId) {
    this.clientId = clientId;
  }

  public Long getAppointmentId() {
    return appointmentId;
  }

  public void setAppointmentId(Long appointmentId) {
    this.appointmentId = appointmentId;
  }

  public Long getInvoiceId() {
    return invoiceId;
  }

  public void setInvoiceId(Long invoiceId) {
    this.invoiceId = invoiceId;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(Instant createdAt) {
    this.createdAt = createdAt;
  }
}
