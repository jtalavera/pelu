package com.cursorpoc.backend.domain;

import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/** RSV-02 criterio 4: this professional does this (bookable) service. */
@Entity
@Table(name = "booking_professional_services")
public class BookingProfessionalService {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "tenant_id", nullable = false)
  private Tenant tenant;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "professional_id", nullable = false)
  private Professional professional;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "service_id", nullable = false)
  private SalonService service;

  protected BookingProfessionalService() {}

  public BookingProfessionalService(
      Tenant tenant, Professional professional, SalonService service) {
    this.tenant = tenant;
    this.professional = professional;
    this.service = service;
  }

  public Long getId() {
    return id;
  }

  public Professional getProfessional() {
    return professional;
  }

  public SalonService getService() {
    return service;
  }
}
