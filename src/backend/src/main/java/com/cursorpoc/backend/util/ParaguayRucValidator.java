package com.cursorpoc.backend.util;

import java.util.regex.Pattern;

/**
 * Paraguay RUC: digits, hyphen, check digit. {@link #isValid} checks the pattern only (no length
 * validation); the check digit is {@link #hasWrongCheckDigit}.
 */
public final class ParaguayRucValidator {

  private static final Pattern PATTERN = Pattern.compile("^\\d+-\\d+$");

  private ParaguayRucValidator() {}

  public static boolean isValid(String ruc) {
    if (ruc == null || ruc.isBlank()) {
      return false;
    }
    return PATTERN.matcher(ruc.trim()).matches();
  }

  /**
   * True for a well-formed RUC whose check digit is not the módulo 11 of its number — what SIFEN
   * rejects with {@code 1309}. A badly formed value is {@link #isValid}'s business. Checked where a
   * RUC is typed; RUCs already stored are still read and printed as they are.
   */
  public static boolean hasWrongCheckDigit(String ruc) {
    if (!isValid(ruc)) {
      return false;
    }
    String[] parts = ruc.trim().split("-", 2);
    int sum = 0;
    int weight = 2;
    for (int i = parts[0].length() - 1; i >= 0; i--) {
      sum += (parts[0].charAt(i) - '0') * weight;
      weight = weight == 11 ? 2 : weight + 1;
    }
    int rest = sum % 11;
    return !parts[1].equals(String.valueOf(rest > 1 ? 11 - rest : 0));
  }

  /** Base RUC digits and check digit, split at the hyphen — e.g. {@code "1137152-8"}. */
  public record RucParts(String base, int checkDigit) {}

  /**
   * Splits a valid RUC into its base digits and check digit (SIFEN D101/dRucEm, D102/dDVEmi).
   *
   * @throws IllegalArgumentException if {@code ruc} does not match {@link #isValid}.
   */
  public static RucParts split(String ruc) {
    if (!isValid(ruc)) {
      throw new IllegalArgumentException("Not a valid RUC: " + ruc);
    }
    String[] parts = ruc.trim().split("-", 2);
    return new RucParts(parts[0], Integer.parseInt(parts[1]));
  }
}
