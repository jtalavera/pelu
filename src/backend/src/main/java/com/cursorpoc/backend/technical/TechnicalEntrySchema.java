package com.cursorpoc.backend.technical;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * HU-FTE-01 criterio 9: the server-side schema of each template (types, ranges and lengths). The
 * values come back normalized — strings trimmed, blank ones dropped — and anything outside the
 * schema (an unknown field, a wrong type, a value too long or out of range) is {@code 400
 * TECHNICAL_ENTRY_INVALID} naming the field. Every template carries {@code generalNotes} (≤ 1000).
 *
 * <p>Version 1: Color keeps the general data of HU-FTE-02 (technique, result, rating); its blocks
 * of products arrive with B2. Libre has free notes (≤ 2000). The other templates arrive with B5.
 */
public final class TechnicalEntrySchema {

  public static final int VERSION = 1;
  static final int GENERAL_NOTES_MAX = 1000;

  private TechnicalEntrySchema() {}

  /**
   * Normalizes {@code raw} against the template, or throws {@link TechnicalEntryInvalidException}.
   */
  public static Map<String, Object> validate(TechnicalTemplate template, Map<String, Object> raw) {
    if (!template.isAvailable()) {
      throw new TechnicalEntryInvalidException("template");
    }
    Map<String, Object> input = raw == null ? Map.of() : raw;
    Set<String> allowed =
        switch (template) {
          case COLOR -> Set.of("technique", "result", "rating", "generalNotes");
          case LIBRE -> Set.of("notes", "generalNotes");
          default -> Set.of();
        };
    for (String key : input.keySet()) {
      if (!allowed.contains(key)) {
        throw new TechnicalEntryInvalidException(key);
      }
    }
    Map<String, Object> out = new LinkedHashMap<>();
    switch (template) {
      case COLOR -> {
        text(input, out, "technique", 120);
        text(input, out, "result", 120);
        rating(input, out, "rating");
      }
      case LIBRE -> text(input, out, "notes", 2000);
      default -> {}
    }
    text(input, out, "generalNotes", GENERAL_NOTES_MAX);
    return out;
  }

  private static void text(Map<String, Object> in, Map<String, Object> out, String key, int max) {
    Object v = in.get(key);
    if (v == null) {
      return;
    }
    if (!(v instanceof String s)) {
      throw new TechnicalEntryInvalidException(key);
    }
    String t = s.trim();
    if (t.isEmpty()) {
      return;
    }
    if (t.length() > max) {
      throw new TechnicalEntryInvalidException(key);
    }
    out.put(key, t);
  }

  private static void rating(Map<String, Object> in, Map<String, Object> out, String key) {
    Object v = in.get(key);
    if (v == null) {
      return;
    }
    if (!(v instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue())) {
      throw new TechnicalEntryInvalidException(key);
    }
    int r = n.intValue();
    if (r < 1 || r > 5) {
      throw new TechnicalEntryInvalidException(key);
    }
    out.put(key, r);
  }
}
