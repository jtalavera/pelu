package com.cursorpoc.backend.web.dto;

import jakarta.validation.constraints.NotNull;
import java.util.List;

/** HU-112: payloads of the «posibles duplicados» screens. */
public final class ClientDuplicateDtos {

  private ClientDuplicateDtos() {}

  /** One ficha of a group, with what the salon needs to choose which one to keep. */
  public record Member(
      ClientResponse client,
      long appointments,
      long invoices,
      long serviceRecords,
      String nextAppointmentAt,
      String createdAt) {}

  /** Fichas that share the normalized name and the normalized phone. */
  public record Group(String fullName, String phone, List<Member> members) {}

  public record Groups(List<Group> groups) {}

  /** {@code mergeClientId} is merged INTO the path's client; {@code email} is the one to keep. */
  public record MergeRequest(@NotNull Long mergeClientId, String email) {}

  public record MergeResponse(
      ClientResponse client,
      long mergedClientId,
      long appointments,
      long invoices,
      long serviceRecords) {}

  public record NotDuplicateRequest(@NotNull Long otherClientId) {}
}
