package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import org.springframework.stereotype.Component;

/**
 * A turno asked for on the public page that the salon has not approved yet: no reminder goes out
 * and a button tap cannot confirm it (HU-WAP-05/06 criterio 4). A turno of the salon's own agenda
 * is never «awaiting approval», whatever its status.
 */
@Component
public class OnlineAwaitingApprovalPolicy implements AwaitingApprovalPolicy {

  @Override
  public boolean isAwaitingApproval(Appointment appointment) {
    return appointment.getSource() == AppointmentSource.ONLINE
        && appointment.getStatus() == AppointmentStatus.PENDING;
  }
}
