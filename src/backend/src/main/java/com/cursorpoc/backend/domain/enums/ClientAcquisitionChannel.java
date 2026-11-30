package com.cursorpoc.backend.domain.enums;

/** HU-69: "¿Cómo nos conoció?" — fixed options; {@link #OTRO} allows a free-text detail. */
public enum ClientAcquisitionChannel {
  INSTAGRAM,
  FACEBOOK,
  TIKTOK,
  GOOGLE,
  RECOMENDACION,
  PASO_POR_EL_LOCAL,
  OTRO,
  /** RSV-05: the client booked through the salon's public page. */
  RESERVA_ONLINE
}
