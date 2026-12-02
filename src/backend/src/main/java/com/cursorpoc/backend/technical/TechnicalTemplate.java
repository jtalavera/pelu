package com.cursorpoc.backend.technical;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Optional;

/**
 * The template of a category's technical record (HU-FTE-01 criterio 1). The fields of each one are
 * defined by the system ({@link TechnicalEntrySchema}); the salon does not edit them. Only the
 * templates with {@link #isAvailable()} can be assigned: Color and Libre first (B1), the rest with
 * B5.
 */
public enum TechnicalTemplate {
  COLOR(true),
  BARBERIA(false),
  UNAS(false),
  TRATAMIENTO(false),
  SPA(false),
  LIBRE(true);

  private final boolean available;

  TechnicalTemplate(boolean available) {
    this.available = available;
  }

  public boolean isAvailable() {
    return available;
  }

  public static Optional<TechnicalTemplate> parse(String raw) {
    if (raw == null || raw.isBlank()) {
      return Optional.empty();
    }
    try {
      return Optional.of(valueOf(raw.trim().toUpperCase(Locale.ROOT)));
    } catch (IllegalArgumentException e) {
      return Optional.empty();
    }
  }

  /**
   * HU-FTE-01 criterio 2: the template the screen proposes for an existing category from its name
   * («Coloración» → Color). Only an available template is proposed; no match is {@code null}.
   */
  public static TechnicalTemplate suggestionFor(String categoryName) {
    String n =
        Normalizer.normalize(categoryName == null ? "" : categoryName, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .toLowerCase(Locale.ROOT);
    TechnicalTemplate guess = null;
    if (containsAny(n, "color", "tint", "mecha", "balayage", "decolor")) {
      guess = COLOR;
    } else if (containsAny(n, "barber")) {
      guess = BARBERIA;
    } else if (containsAny(n, "unas", "manicur", "pedicur", "nail")) {
      guess = UNAS;
    } else if (containsAny(n, "tratamiento", "keratin", "botox")) {
      guess = TRATAMIENTO;
    } else if (containsAny(n, "spa", "masaje", "facial")) {
      guess = SPA;
    }
    return guess != null && guess.isAvailable() ? guess : null;
  }

  private static boolean containsAny(String text, String... parts) {
    for (String p : parts) {
      if (text.contains(p)) {
        return true;
      }
    }
    return false;
  }
}
