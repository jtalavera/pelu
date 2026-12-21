package com.cursorpoc.backend.service;

import java.net.http.HttpHeaders;

/**
 * Diagnostic text for a SIFEN HTTP response whose body is not the expected SOAP envelope.
 *
 * <p>2026-12-20 (dev): every SIFEN call started answering {@code 302 Location: /vdesk/hangup.php3}
 * from the SET's F5 BigIP (it drops the session when the TLS client certificate is not accepted, or
 * the environment is down), and the only trace was "response could not be parsed httpStatus=302".
 * This adds what is needed to tell an outage from a certificate rejection from a real malformed
 * reply, without logging anything of ours: only response metadata and a short, single-line snippet
 * of the SET's own body.
 */
final class SifenUnparsedResponse {

  /** Marker for a redirect/auth-style rejection coming from the SET's gateway (greppable). */
  static final String CONNECTION_REJECTED = "SIFEN_CONNECTION_REJECTED";

  private static final int MAX_FIELD_CHARS = 200;

  private SifenUnparsedResponse() {}

  /**
   * One-line description such as {@code httpStatus=302 location=/vdesk/hangup.php3 server=BigIP
   * contentType=- bodyChars=0 reason=SIFEN_CONNECTION_REJECTED}.
   */
  static String describe(int httpStatus, HttpHeaders headers, String body) {
    StringBuilder sb = new StringBuilder("httpStatus=").append(httpStatus);
    String location = header(headers, "Location");
    sb.append(" location=").append(location == null ? "-" : oneLine(location));
    String server = header(headers, "Server");
    sb.append(" server=").append(server == null ? "-" : oneLine(server));
    String contentType = header(headers, "Content-Type");
    sb.append(" contentType=").append(contentType == null ? "-" : oneLine(contentType));
    int bodyChars = body == null ? 0 : body.length();
    sb.append(" bodyChars=").append(bodyChars);
    if (bodyChars > 0) {
      sb.append(" bodySnippet=\"").append(oneLine(body)).append('"');
    }
    if (isGatewayRejection(httpStatus, location)) {
      sb.append(" reason=").append(CONNECTION_REJECTED);
    }
    return sb.toString();
  }

  /** A 3xx (any redirect) is never a valid SOAP answer: the gateway turned the call away. */
  static boolean isGatewayRejection(int httpStatus, String location) {
    return (httpStatus >= 300 && httpStatus < 400) || location != null;
  }

  private static String header(HttpHeaders headers, String name) {
    return headers == null ? null : headers.firstValue(name).orElse(null);
  }

  private static String oneLine(String value) {
    String flat = value.replaceAll("\\s+", " ").trim();
    return flat.length() <= MAX_FIELD_CHARS ? flat : flat.substring(0, MAX_FIELD_CHARS) + "...";
  }
}
