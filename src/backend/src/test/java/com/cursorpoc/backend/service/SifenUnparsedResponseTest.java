package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpHeaders;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SifenUnparsedResponseTest {

  private static HttpHeaders headers(Map<String, List<String>> map) {
    return HttpHeaders.of(map, (k, v) -> true);
  }

  @Test
  void describe_f5HangupRedirect_showsLocationServerAndFlagsConnectionRejected() {
    String text =
        SifenUnparsedResponse.describe(
            302,
            headers(Map.of("Location", List.of("/vdesk/hangup.php3"), "Server", List.of("BigIP"))),
            "");

    assertThat(text)
        .contains("httpStatus=302")
        .contains("location=/vdesk/hangup.php3")
        .contains("server=BigIP")
        .contains("bodyChars=0")
        .contains("reason=SIFEN_CONNECTION_REJECTED")
        .doesNotContain("bodySnippet");
  }

  @Test
  void describe_malformedBody_includesShortSingleLineSnippetAndNoRejectionFlag() {
    String text =
        SifenUnparsedResponse.describe(
            400, headers(Map.of("Content-Type", List.of("text/html"))), "<html>\n  Bad\n request");

    assertThat(text)
        .contains("httpStatus=400")
        .contains("contentType=text/html")
        .contains("location=-")
        .contains("bodySnippet=\"<html> Bad request\"")
        .doesNotContain("SIFEN_CONNECTION_REJECTED");
  }

  @Test
  void describe_truncatesLongBodiesAndToleratesNulls() {
    String text = SifenUnparsedResponse.describe(502, null, "x".repeat(5000));

    assertThat(text).contains("bodyChars=5000").contains("server=-");
    assertThat(text.length()).isLessThan(400);
    assertThat(SifenUnparsedResponse.describe(200, null, null)).contains("bodyChars=0");
  }
}
