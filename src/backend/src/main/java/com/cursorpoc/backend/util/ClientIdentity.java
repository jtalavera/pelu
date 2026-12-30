package com.cursorpoc.backend.util;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.enums.ClientIdentityDocumentType;
import java.util.Locale;
import java.util.Optional;

/**
 * HU-144: the single definition of «the same person». Two fichas are the same person when they have
 * the same normalized phone AND the same document (RUC, or CI / other identity document: the one
 * shown on the ficha). The name never counts. A ficha without a usable phone or without a document
 * has no identity key and is never compared. The duplicates radar (HU-112), the merge guard, the
 * client creation and the online booking all use this class, so they cannot disagree.
 */
public final class ClientIdentity {

  private ClientIdentity() {}

  /**
   * A document written any way («4.123.456», «4123456», «80000005-6», «800000056») reduced to
   * letters and digits in upper case; empty when nothing is left.
   */
  public static Optional<String> normalizeDocument(String raw) {
    if (raw == null) return Optional.empty();
    String clean = raw.replaceAll("[^\\p{L}\\p{N}]", "").toUpperCase(Locale.ROOT);
    return clean.isEmpty() ? Optional.empty() : Optional.of(clean);
  }

  /** {@code <E.164 phone>|<document>}, or empty when either part is missing. */
  public static Optional<String> key(String phone, String document) {
    Optional<String> p = PhoneNumberNormalizer.normalize(phone);
    Optional<String> d = normalizeDocument(document);
    return p.isPresent() && d.isPresent() ? Optional.of(p.get() + "|" + d.get()) : Optional.empty();
  }

  /**
   * The document of a ficha: the ONE the screens show, chosen by its type: RUC for type RUC, the CI
   * / identity number for any other type (nothing for «innominado»); a ficha without a type shows
   * its RUC when it has one, otherwise its CI. A second number stored on the same ficha (an old
   * import, a merge) is not shown anywhere, so it never counts.
   */
  public static Optional<String> document(Client c) {
    ClientIdentityDocumentType type = c.getIdentityDocumentType();
    if (type == ClientIdentityDocumentType.RUC) return normalizeDocument(c.getRuc());
    if (type == ClientIdentityDocumentType.INNOMINADO) return Optional.empty();
    if (type != null) return normalizeDocument(c.getIdentityDocumentNumber());
    Optional<String> ruc = normalizeDocument(c.getRuc());
    return ruc.isPresent() ? ruc : normalizeDocument(c.getIdentityDocumentNumber());
  }

  /** The identity key of a ficha, or empty when it has no usable phone or no document. */
  public static Optional<String> key(Client c) {
    Optional<String> d = document(c);
    return d.isPresent() ? key(c.getPhone(), d.get()) : Optional.empty();
  }

  /** Whether two fichas are the same person: both have a key and it is the same one. */
  public static boolean same(Client a, Client b) {
    Optional<String> ka = key(a);
    return ka.isPresent() && ka.equals(key(b));
  }

  /** Whether the text is written like a RUC: digits, a hyphen and the check digit. */
  public static boolean looksLikeRuc(String raw) {
    return raw != null && ParaguayRucValidator.isValid(raw.trim());
  }
}
