package com.cursorpoc.backend.web.dto;

public record AppointmentResponse(
    long id,
    Long clientId,
    String clientName,
    long professionalId,
    String professionalName,
    long serviceId,
    String serviceName,
    int durationMinutes,
    String startAt,
    String endAt,
    String status,
    String cancelReason,
    // Issue #218 follow-up: null until the ~24h-ahead reminder email has actually been sent for
    // this appointment's current startAt slot (AppointmentReminderScheduler).
    String reminderSentAt,
    // HU-69: the client's birthday falls on this appointment's day (server zone). Shown as a cake
    // icon to admins and professionals alike — it never reveals the date or the age.
    boolean clientBirthdayOnDay,
    // The ficha de servicio of this turno (null while it has none): the Inicio and the Agenda show
    // "Crear o asignar ficha" or "Ir a la ficha" from it.
    Long serviceRecordId,
    // The issued invoice that charged this turno (through its ficha or directly); null while it is
    // not charged. The Agenda offers "Cobrar" only without it and "Ver comprobante" with it.
    Long invoiceId,
    // RSV-07: where the turno came from (STAFF, ONLINE, ASSISTANT); the Agenda labels ONLINE ones.
    String source,
    // HU-FTE-06: the TYPE of the health alert of this turno's client (never the detail): POSITIVE,
    // NO_VALID_TEST or ALLERGY; null when there is none (or the module is off). Set in batch.
    String patchAlert) {

  /** The shape before HU-FTE-06 (no alert indicator). */
  public AppointmentResponse(
      long id,
      Long clientId,
      String clientName,
      long professionalId,
      String professionalName,
      long serviceId,
      String serviceName,
      int durationMinutes,
      String startAt,
      String endAt,
      String status,
      String cancelReason,
      String reminderSentAt,
      boolean clientBirthdayOnDay,
      Long serviceRecordId,
      Long invoiceId,
      String source) {
    this(
        id,
        clientId,
        clientName,
        professionalId,
        professionalName,
        serviceId,
        serviceName,
        durationMinutes,
        startAt,
        endAt,
        status,
        cancelReason,
        reminderSentAt,
        clientBirthdayOnDay,
        serviceRecordId,
        invoiceId,
        source,
        null);
  }

  public AppointmentResponse withPatchAlert(String type) {
    return new AppointmentResponse(
        id,
        clientId,
        clientName,
        professionalId,
        professionalName,
        serviceId,
        serviceName,
        durationMinutes,
        startAt,
        endAt,
        status,
        cancelReason,
        reminderSentAt,
        clientBirthdayOnDay,
        serviceRecordId,
        invoiceId,
        source,
        type);
  }

  /** A turno of the salon's own agenda (the shape every caller used before RSV-07). */
  public AppointmentResponse(
      long id,
      Long clientId,
      String clientName,
      long professionalId,
      String professionalName,
      long serviceId,
      String serviceName,
      int durationMinutes,
      String startAt,
      String endAt,
      String status,
      String cancelReason,
      String reminderSentAt,
      boolean clientBirthdayOnDay,
      Long serviceRecordId,
      Long invoiceId) {
    this(
        id,
        clientId,
        clientName,
        professionalId,
        professionalName,
        serviceId,
        serviceName,
        durationMinutes,
        startAt,
        endAt,
        status,
        cancelReason,
        reminderSentAt,
        clientBirthdayOnDay,
        serviceRecordId,
        invoiceId,
        "STAFF");
  }
}
