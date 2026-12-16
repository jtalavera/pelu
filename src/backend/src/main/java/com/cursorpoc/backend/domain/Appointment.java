package com.cursorpoc.backend.domain;

import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "appointments")
public class Appointment {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "tenant_id", nullable = false)
  private Tenant tenant;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "client_id")
  private Client client;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "professional_id", nullable = false)
  private Professional professional;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "service_id", nullable = false)
  private SalonService salonService;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "start_at", nullable = false)
  private Instant startAt;

  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "end_at", nullable = false)
  private Instant endAt;

  @Enumerated(EnumType.STRING)
  @Column(nullable = false, length = 32)
  private AppointmentStatus status;

  /**
   * The ficha de servicio of this turno: a turno has at most one ficha, while a ficha may belong to
   * several turnos. Null while the turno has none.
   */
  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "service_record_id")
  private ServiceRecord serviceRecord;

  @Column(name = "cancel_reason", length = 500)
  private String cancelReason;

  /**
   * Issue #218: when the ~24h-ahead reminder email was sent for this appointment's <em>current</em>
   * {@code startAt}. Null means "not sent yet for the current slot" — {@link
   * com.cursorpoc.backend.service.AppointmentService#update} resets it to {@code null} whenever
   * {@code startAt} actually changes, so a reschedule always gets a fresh reminder for its new
   * time.
   */
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "reminder_sent_at")
  private Instant reminderSentAt;

  /**
   * HU-WAP-06: when the client tapped «Confirmo» for the current slot (cleared on a reschedule).
   */
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "client_confirmed_at")
  private Instant clientConfirmedAt;

  public Long getId() {
    return id;
  }

  public void setId(Long id) {
    this.id = id;
  }

  public Tenant getTenant() {
    return tenant;
  }

  public void setTenant(Tenant tenant) {
    this.tenant = tenant;
  }

  public Client getClient() {
    return client;
  }

  public void setClient(Client client) {
    this.client = client;
  }

  public Professional getProfessional() {
    return professional;
  }

  public void setProfessional(Professional professional) {
    this.professional = professional;
  }

  public SalonService getSalonService() {
    return salonService;
  }

  public void setSalonService(SalonService salonService) {
    this.salonService = salonService;
  }

  public Instant getStartAt() {
    return startAt;
  }

  public void setStartAt(Instant startAt) {
    this.startAt = startAt;
  }

  public Instant getEndAt() {
    return endAt;
  }

  public void setEndAt(Instant endAt) {
    this.endAt = endAt;
  }

  public AppointmentStatus getStatus() {
    return status;
  }

  public void setStatus(AppointmentStatus status) {
    this.status = status;
  }

  public ServiceRecord getServiceRecord() {
    return serviceRecord;
  }

  public void setServiceRecord(ServiceRecord serviceRecord) {
    this.serviceRecord = serviceRecord;
  }

  public String getCancelReason() {
    return cancelReason;
  }

  public void setCancelReason(String cancelReason) {
    this.cancelReason = cancelReason;
  }

  public Instant getClientConfirmedAt() {
    return clientConfirmedAt;
  }

  public void setClientConfirmedAt(Instant clientConfirmedAt) {
    this.clientConfirmedAt = clientConfirmedAt;
  }

  public Instant getReminderSentAt() {
    return reminderSentAt;
  }

  public void setReminderSentAt(Instant reminderSentAt) {
    this.reminderSentAt = reminderSentAt;
  }

  /** V122: where the turno was created. Existing turnos are {@code STAFF}. */
  @Enumerated(EnumType.STRING)
  @Column(name = "source", nullable = false, length = 16)
  private AppointmentSource source = AppointmentSource.STAFF;

  /** V122 (online booking): the VERIFIED phone of the person who booked, E.164. */
  @Column(name = "contact_phone", length = 32)
  private String contactPhone;

  @Column(name = "contact_email", length = 200)
  private String contactEmail;

  /** The consent box of the booking form: messages of THIS turno may go over WhatsApp. */
  @Column(name = "contact_whatsapp_opt_in", nullable = false)
  private boolean contactWhatsappOptIn;

  /** Bumped to invalidate the management links of this turno (A5). */
  @Column(name = "manage_token_version", nullable = false)
  private int manageTokenVersion;

  /** When the turno started waiting for the salon's approval (RSV-07). */
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "requested_at")
  private Instant requestedAt;

  /** When the salon proposed another time; the client's pick then confirms directly (RSV-07). */
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "proposal_sent_at")
  private Instant proposalSentAt;

  /** RSV-10: the link the booking came from (a {@code BookingOrigin} key), or null. */
  @Column(name = "booking_origin", length = 16)
  private String bookingOrigin;

  /** RSV-10: when the online booking was made (the share screen counts the last 30 days). */
  @JdbcTypeCode(SqlTypes.TIMESTAMP)
  @Column(name = "booked_at")
  private Instant bookedAt;

  /** Optional note of the person who booked online (max 200). Never sent in messages. */
  @Column(name = "booking_note", length = 200)
  private String bookingNote;

  public AppointmentSource getSource() {
    return source;
  }

  public void setSource(AppointmentSource source) {
    this.source = source;
  }

  public String getContactPhone() {
    return contactPhone;
  }

  public void setContactPhone(String contactPhone) {
    this.contactPhone = contactPhone;
  }

  public String getContactEmail() {
    return contactEmail;
  }

  public void setContactEmail(String contactEmail) {
    this.contactEmail = contactEmail;
  }

  public boolean isContactWhatsappOptIn() {
    return contactWhatsappOptIn;
  }

  public void setContactWhatsappOptIn(boolean contactWhatsappOptIn) {
    this.contactWhatsappOptIn = contactWhatsappOptIn;
  }

  public int getManageTokenVersion() {
    return manageTokenVersion;
  }

  public void setManageTokenVersion(int manageTokenVersion) {
    this.manageTokenVersion = manageTokenVersion;
  }

  public String getBookingOrigin() {
    return bookingOrigin;
  }

  public void setBookingOrigin(String bookingOrigin) {
    this.bookingOrigin = bookingOrigin;
  }

  public Instant getBookedAt() {
    return bookedAt;
  }

  public void setBookedAt(Instant bookedAt) {
    this.bookedAt = bookedAt;
  }

  public Instant getRequestedAt() {
    return requestedAt;
  }

  public void setRequestedAt(Instant requestedAt) {
    this.requestedAt = requestedAt;
  }

  public Instant getProposalSentAt() {
    return proposalSentAt;
  }

  public void setProposalSentAt(Instant proposalSentAt) {
    this.proposalSentAt = proposalSentAt;
  }

  public String getBookingNote() {
    return bookingNote;
  }

  public void setBookingNote(String bookingNote) {
    this.bookingNote = bookingNote;
  }
}
