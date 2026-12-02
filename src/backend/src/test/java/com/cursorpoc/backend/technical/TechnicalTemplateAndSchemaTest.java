package com.cursorpoc.backend.technical;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * HU-FTE-01 criterios 1, 2 y 9: the templates, the name-based suggestion and the schema of each
 * template.
 */
class TechnicalTemplateAndSchemaTest {

  private static void assertInvalid(TechnicalTemplate t, Map<String, Object> values, String field) {
    assertThatThrownBy(() -> TechnicalEntrySchema.validate(t, values))
        .isInstanceOfSatisfying(
            TechnicalEntryInvalidException.class, e -> assertThat(e.getField()).isEqualTo(field));
  }

  // ── Templates ──────────────────────────────────────────────────────────────────────────────

  @Test
  void onlyColorAndLibreAreAvailableForNow() {
    for (TechnicalTemplate t : TechnicalTemplate.values()) {
      boolean expected = t == TechnicalTemplate.COLOR || t == TechnicalTemplate.LIBRE;
      assertThat(t.isAvailable()).as(t.name()).isEqualTo(expected);
    }
  }

  @Test
  void parseIsLenientAboutCaseAndSpacesAndRefusesTheRest() {
    assertThat(TechnicalTemplate.parse(" color ")).contains(TechnicalTemplate.COLOR);
    assertThat(TechnicalTemplate.parse("Libre")).contains(TechnicalTemplate.LIBRE);
    assertThat(TechnicalTemplate.parse(null)).isEmpty();
    assertThat(TechnicalTemplate.parse("  ")).isEmpty();
    assertThat(TechnicalTemplate.parse("PELUQUERIA")).isEmpty();
  }

  @Test
  void aCategoryNameProposesAnAvailableTemplate() {
    assertThat(TechnicalTemplate.suggestionFor("Coloración")).isEqualTo(TechnicalTemplate.COLOR);
    assertThat(TechnicalTemplate.suggestionFor("COLOR Y MECHAS"))
        .isEqualTo(TechnicalTemplate.COLOR);
    assertThat(TechnicalTemplate.suggestionFor("Tintura")).isEqualTo(TechnicalTemplate.COLOR);
    assertThat(TechnicalTemplate.suggestionFor("Balayage")).isEqualTo(TechnicalTemplate.COLOR);
  }

  @Test
  void noMatch_orAMatchOfATemplateNotAvailableYet_proposesNothing() {
    assertThat(TechnicalTemplate.suggestionFor("Corte de cabello")).isNull();
    assertThat(TechnicalTemplate.suggestionFor("Barbería")).isNull(); // BARBERIA arrives with B5
    assertThat(TechnicalTemplate.suggestionFor("Uñas")).isNull();
    assertThat(TechnicalTemplate.suggestionFor("Spa")).isNull();
    assertThat(TechnicalTemplate.suggestionFor(null)).isNull();
  }

  // ── Color ──────────────────────────────────────────────────────────────────────────────────

  @Test
  void color_acceptsItsGeneralDataAndNormalizesThem() {
    Map<String, Object> in = new HashMap<>();
    in.put("technique", "  Balayage a mano alzada ");
    in.put("result", "Rubio ceniza");
    in.put("rating", 4);
    in.put("generalNotes", "   ");
    Map<String, Object> out = TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, in);

    assertThat(out)
        .containsEntry("technique", "Balayage a mano alzada")
        .containsEntry("result", "Rubio ceniza")
        .containsEntry("rating", 4)
        .doesNotContainKey("generalNotes"); // blank = left out
  }

  @Test
  void color_limitsAreInclusive() {
    TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, Map.of("technique", "x".repeat(120)));
    TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, Map.of("result", "x".repeat(120)));
    TechnicalEntrySchema.validate(
        TechnicalTemplate.COLOR, Map.of("generalNotes", "x".repeat(1000)));
    TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, Map.of("rating", 1));
    TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, Map.of("rating", 5));

    assertInvalid(TechnicalTemplate.COLOR, Map.of("technique", "x".repeat(121)), "technique");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("result", "x".repeat(121)), "result");
    assertInvalid(
        TechnicalTemplate.COLOR, Map.of("generalNotes", "x".repeat(1001)), "generalNotes");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("rating", 0), "rating");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("rating", 6), "rating");
  }

  @Test
  void color_refusesWrongTypesAndUnknownFields() {
    assertInvalid(TechnicalTemplate.COLOR, Map.of("rating", "4"), "rating");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("rating", 3.5), "rating");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("technique", 12), "technique");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("notes", "es de Libre"), "notes");
    assertInvalid(TechnicalTemplate.COLOR, Map.of("price", 100000), "price"); // no amounts (RT-10)
  }

  // ── Libre ──────────────────────────────────────────────────────────────────────────────────

  @Test
  void libre_hasFreeNotesUpTo2000() {
    assertThat(
            TechnicalEntrySchema.validate(
                TechnicalTemplate.LIBRE, Map.of("notes", "  Cambió el largo  ")))
        .containsEntry("notes", "Cambió el largo");
    TechnicalEntrySchema.validate(TechnicalTemplate.LIBRE, Map.of("notes", "x".repeat(2000)));
    assertInvalid(TechnicalTemplate.LIBRE, Map.of("notes", "x".repeat(2001)), "notes");
    assertInvalid(TechnicalTemplate.LIBRE, Map.of("technique", "x"), "technique");
  }

  @Test
  void anEmptyRecordIsValid_andANullOneToo() {
    assertThat(TechnicalEntrySchema.validate(TechnicalTemplate.LIBRE, Map.of())).isEmpty();
    assertThat(TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, null)).isEmpty();
  }

  @Test
  void aTemplateNotAvailableYetCannotBeValidated() {
    assertInvalid(TechnicalTemplate.BARBERIA, Map.of(), "template");
  }
}
