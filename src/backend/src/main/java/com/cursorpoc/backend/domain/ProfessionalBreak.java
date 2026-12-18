package com.cursorpoc.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

/** HU-79: the daily break of a professional (one per professional), e.g. lunch 12:00–13:00. */
@Entity
@Table(name = "professional_breaks")
public class ProfessionalBreak {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "professional_id", nullable = false)
  private Professional professional;

  @Column(name = "start_time", nullable = false)
  private LocalTime startTime;

  @Column(name = "end_time", nullable = false)
  private LocalTime endTime;

  @Column(name = "label", length = 40)
  private String label;

  /** Bit (d - 1) set means the break applies on weekday d (1 = Monday .. 7 = Sunday). */
  @Column(name = "days_mask", nullable = false)
  private short daysMask;

  public static short maskOf(List<Short> days) {
    int mask = 0;
    for (short d : days) {
      mask |= 1 << (d - 1);
    }
    return (short) mask;
  }

  public boolean appliesOn(int dayOfWeek) {
    return dayOfWeek >= 1 && dayOfWeek <= 7 && (daysMask & (1 << (dayOfWeek - 1))) != 0;
  }

  public List<Short> days() {
    List<Short> days = new ArrayList<>();
    for (short d = 1; d <= 7; d++) {
      if (appliesOn(d)) {
        days.add(d);
      }
    }
    return days;
  }

  public Long getId() {
    return id;
  }

  public void setId(Long id) {
    this.id = id;
  }

  public Professional getProfessional() {
    return professional;
  }

  public void setProfessional(Professional professional) {
    this.professional = professional;
  }

  public LocalTime getStartTime() {
    return startTime;
  }

  public void setStartTime(LocalTime startTime) {
    this.startTime = startTime;
  }

  public LocalTime getEndTime() {
    return endTime;
  }

  public void setEndTime(LocalTime endTime) {
    this.endTime = endTime;
  }

  public String getLabel() {
    return label;
  }

  public void setLabel(String label) {
    this.label = label;
  }

  public short getDaysMask() {
    return daysMask;
  }

  public void setDaysMask(short daysMask) {
    this.daysMask = daysMask;
  }
}
