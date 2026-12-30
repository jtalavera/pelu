package com.cursorpoc.backend.util;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.enums.ClientIdentityDocumentType;
import org.junit.jupiter.api.Test;

/** HU-144: the single definition of «the same person» (normalized phone + CI / RUC). */
class ClientIdentityTest {

  private static Client client(String name, String phone, String ruc, String ci) {
    Client c = new Client();
    c.setFullName(name);
    c.setPhone(phone);
    c.setRuc(ruc);
    c.setIdentityDocumentNumber(ci);
    return c;
  }

  @Test
  void aDocumentIsReducedToLettersAndDigitsInUpperCase() {
    assertThat(ClientIdentity.normalizeDocument("4.123.456")).contains("4123456");
    assertThat(ClientIdentity.normalizeDocument(" 80000005-6 ")).contains("800000056");
    assertThat(ClientIdentity.normalizeDocument("ab 123")).contains("AB123");
    assertThat(ClientIdentity.normalizeDocument("..- ")).isEmpty();
    assertThat(ClientIdentity.normalizeDocument(null)).isEmpty();
  }

  @Test
  void aFichaCountsOnlyTheDocumentItShows_chosenByItsType() {
    var rucType = client("A", "0981 111 222", "80000005-6", "4123456");
    rucType.setIdentityDocumentType(ClientIdentityDocumentType.RUC);
    var ciType = client("A", "0981 111 222", "80000005-6", "4123456");
    ciType.setIdentityDocumentType(ClientIdentityDocumentType.CEDULA_PARAGUAYA);
    var innominado = client("A", "0981 111 222", "80000005-6", "4123456");
    innominado.setIdentityDocumentType(ClientIdentityDocumentType.INNOMINADO);
    var untyped = client("A", "0981 111 222", "80000005-6", "4123456"); // an old ficha: RUC first
    var untypedCi = client("A", "0981 111 222", null, "4123456");

    assertThat(ClientIdentity.document(rucType)).contains("800000056");
    assertThat(ClientIdentity.document(ciType)).contains("4123456");
    assertThat(ClientIdentity.document(innominado)).isEmpty();
    assertThat(ClientIdentity.document(untyped)).contains("800000056");
    assertThat(ClientIdentity.document(untypedCi)).contains("4123456");
    // The hidden second number never matches: only what the screen shows counts.
    assertThat(ClientIdentity.same(rucType, ciType)).isFalse();
    assertThat(ClientIdentity.same(ciType, untypedCi)).isTrue();
    assertThat(ClientIdentity.key(innominado)).isEmpty();
  }

  @Test
  void theKeyNeedsAUsablePhoneAndADocument_andTheNameNeverCounts() {
    var a = client("ANDREA DUARTE", "(0982) 402-579", null, "4123456");
    var b = client("ANDREA DUARTE RODRÍGUEZ", "+595982402579", null, "4.123.456");

    assertThat(ClientIdentity.key(a)).isPresent().isEqualTo(ClientIdentity.key(b));
    assertThat(ClientIdentity.same(a, b)).isTrue();
    assertThat(ClientIdentity.key(client("X", "(0982) 402-579", null, null))).isEmpty();
    assertThat(ClientIdentity.key(client("X", null, null, "4123456"))).isEmpty();
    assertThat(ClientIdentity.key(client("X", "021 123 456", null, "4123456"))).isEmpty();
    assertThat(ClientIdentity.same(client("X", null, null, null), client("Y", null, null, null)))
        .isFalse();
    assertThat(ClientIdentity.key("0982 402 579", "4123456"))
        .isEqualTo(ClientIdentity.key("+595982402579", "4.123.456"));
  }

  @Test
  void aRucLooksLikeDigitsHyphenAndCheckDigit() {
    assertThat(ClientIdentity.looksLikeRuc("80000005-6")).isTrue();
    assertThat(ClientIdentity.looksLikeRuc(" 4123456-7 ")).isTrue();
    assertThat(ClientIdentity.looksLikeRuc("4123456")).isFalse();
    assertThat(ClientIdentity.looksLikeRuc("AB-123")).isFalse();
    assertThat(ClientIdentity.looksLikeRuc(null)).isFalse();
  }
}
