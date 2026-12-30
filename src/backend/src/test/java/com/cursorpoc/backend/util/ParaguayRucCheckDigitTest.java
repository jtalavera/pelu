package com.cursorpoc.backend.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Módulo 11 check digit, the rule SIFEN applies (rejection 1309 when it does not match). */
class ParaguayRucCheckDigitTest {

  // 1137152-8 is the real pilot issuer RUC; 80023456-1 is the one behind invoice 0010018.
  @ParameterizedTest
  @ValueSource(strings = {"1137152-8", "80000005-6", "80023456-1", "12345678-9", " 1137152-8 "})
  void acceptsTheRightCheckDigit(String ruc) {
    assertThat(ParaguayRucValidator.hasWrongCheckDigit(ruc)).isFalse();
  }

  @ParameterizedTest
  @ValueSource(strings = {"80023456-7", "80000005-5", "1137152-18"})
  void flagsAWrongCheckDigit(String ruc) {
    assertThat(ParaguayRucValidator.hasWrongCheckDigit(ruc)).isTrue();
  }

  @Test
  void weightsStartOverAfterEleven() {
    // 12 digits: the 11th from the right is weighted 2 again (sum 5, digit 6; without the restart
    // it would be 7).
    assertThat(ParaguayRucValidator.hasWrongCheckDigit("100000000001-6")).isFalse();
  }

  /** A badly formed value is the format rule's business, not this one's. */
  @ParameterizedTest
  @ValueSource(strings = {"80000005", "abc-1", ""})
  void doesNotJudgeBadlyFormedValues(String ruc) {
    assertThat(ParaguayRucValidator.hasWrongCheckDigit(ruc)).isFalse();
  }
}
