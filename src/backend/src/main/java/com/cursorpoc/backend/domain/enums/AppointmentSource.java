package com.cursorpoc.backend.domain.enums;

/** Where a turno was created (V119). Turnos made before the column existed are {@link #STAFF}. */
public enum AppointmentSource {
  /** The salon's own agenda. */
  STAFF,
  /** The public booking page (RSV-05). */
  ONLINE,
  /** The conversational assistant (confirmed by a person). */
  ASSISTANT
}
