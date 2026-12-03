package com.cursorpoc.backend.technical;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.List;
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

  // ── Color: formula blocks (HU-FTE-02) ──────────────────────────────────────────────────────

  private static final TechnicalEntrySchema.ProductLookup CATALOG =
      id ->
          id == 7
              ? new TechnicalEntrySchema.ProductRef(7, "Majirel 7.1", true)
              : id == 8 ? new TechnicalEntrySchema.ProductRef(8, "Viejo 6", false) : null;

  private static Map<String, Object> component(
      Object productId, String name, Object quantity, Object unit) {
    Map<String, Object> c = new java.util.LinkedHashMap<>();
    if (productId != null) {
      c.put("productId", productId);
    }
    if (name != null) {
      c.put("name", name);
    }
    c.put("quantity", quantity);
    c.put("unit", unit);
    return c;
  }

  private static Map<String, Object> block(String zone, Object... components) {
    Map<String, Object> b = new java.util.LinkedHashMap<>();
    b.put("zone", zone);
    b.put("components", List.of(components));
    return b;
  }

  private static Map<String, Object> color(Map<String, Object>... blocks) {
    return Map.of("blocks", List.of(blocks));
  }

  private static void assertColorInvalid(Map<String, Object> values, String field) {
    assertThatThrownBy(
            () -> TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, values, CATALOG, Map.of()))
        .isInstanceOfSatisfying(
            TechnicalEntryInvalidException.class, e -> assertThat(e.getField()).isEqualTo(field));
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> colorOk(Map<String, Object> values) {
    return TechnicalEntrySchema.validate(TechnicalTemplate.COLOR, values, CATALOG, Map.of());
  }

  @Test
  void colorFormula_keepsBlocksWithCatalogAndFreeTextComponents() {
    Map<String, Object> oxidizer = new java.util.LinkedHashMap<>();
    oxidizer.put("volume", 20);
    oxidizer.put("quantity", 60);
    oxidizer.put("unit", "ml");
    oxidizer.put("ratio", " 1 : 1,5 ");
    Map<String, Object> root =
        block(
            "ROOT",
            component(7L, "ignorado", 30, "g"),
            component(null, "  Tóner casero ", 12.345, "g"));
    root.put("oxidizer", oxidizer);
    root.put("poseMinutes", 35);

    Map<String, Object> out = colorOk(Map.of("technique", "Balayage", "blocks", List.of(root)));

    assertThat(out).containsEntry("technique", "Balayage");
    Map<?, ?> b = (Map<?, ?>) ((List<?>) out.get("blocks")).get(0);
    assertThat(b.get("zone")).isEqualTo("ROOT");
    assertThat(b.get("poseMinutes")).isEqualTo(35);
    List<?> comps = (List<?>) b.get("components");
    Map<?, ?> catalog = (Map<?, ?>) comps.get(0);
    assertThat(catalog.get("productId")).isEqualTo(7L);
    assertThat(catalog.get("name"))
        .isEqualTo("Majirel 7.1"); // the snapshot, never what the client sent
    Map<?, ?> free = (Map<?, ?>) comps.get(1);
    assertThat(free.containsKey("productId")).isFalse();
    assertThat(free.get("name")).isEqualTo("Tóner casero");
    assertThat(((java.math.BigDecimal) free.get("quantity")).toPlainString()).isEqualTo("12.35");
    Map<?, ?> ox = (Map<?, ?>) b.get("oxidizer");
    assertThat(ox.get("volume")).isEqualTo("20");
    assertThat(ox.get("ratio")).isEqualTo("1 : 1,5");
  }

  @Test
  void colorFormula_limitsBlocksAndComponents() {
    @SuppressWarnings("unchecked")
    Map<String, Object> four =
        Map.of("blocks", List.of(block("ROOT"), block("LENGTHS"), block("ENDS"), block("TONER")));
    assertThat(colorOk(four)).containsKey("blocks");
    assertColorInvalid(
        Map.of(
            "blocks",
            List.of(block("ROOT"), block("LENGTHS"), block("ENDS"), block("TONER"), block("ROOT"))),
        "blocks");
    Object[] seven = new Object[7];
    for (int i = 0; i < 7; i++) {
      seven[i] = component(null, "P" + i, 1, "g");
    }
    assertColorInvalid(Map.of("blocks", List.of(block("ROOT", seven))), "blocks[0].components");
  }

  @Test
  void colorFormula_zoneRules() {
    assertColorInvalid(Map.of("blocks", List.of(block("NOPE"))), "blocks[0].zone");
    assertColorInvalid(
        Map.of("blocks", List.of(block("OTHER"))), "blocks[0].zoneName"); // «Otra» needs a name
    Map<String, Object> other = block("OTHER");
    other.put("zoneName", "Contorno");
    assertThat(colorOk(Map.of("blocks", List.of(other)))).containsKey("blocks");
    Map<String, Object> named = block("ROOT");
    named.put("zoneName", "no va");
    assertColorInvalid(Map.of("blocks", List.of(named)), "blocks[0].zoneName");
  }

  @Test
  void colorFormula_componentRules() {
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, null, 10, "g")))),
        "blocks[0].components[0].name");
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, "x", 0, "g")))),
        "blocks[0].components[0].quantity");
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, "x", -1, "g")))),
        "blocks[0].components[0].quantity");
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, "x", 1000.01, "g")))),
        "blocks[0].components[0].quantity");
    colorOk(Map.of("blocks", List.of(block("ROOT", component(null, "x", 1000, "g")))));
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, "x", 5, "kg")))),
        "blocks[0].components[0].unit");
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(null, "x", "5", "g")))),
        "blocks[0].components[0].quantity");
    Map<String, Object> tone = component(null, "x", 5, "ml");
    tone.put("tone", "t".repeat(41));
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", tone))), "blocks[0].components[0].tone");
    Map<String, Object> price = component(null, "x", 5, "ml");
    price.put("price", 1000); // no amounts (RT-10)
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", price))), "blocks[0].components[0].price");
  }

  @Test
  void colorFormula_aCatalogProductMustBeThePoductOfTheSalonAndActive() {
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(99L, null, 5, "g")))),
        "blocks[0].components[0].productId"); // other salon / a SERVICE
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component(8L, null, 5, "g")))),
        "blocks[0].components[0].productId"); // deactivated, new
    assertColorInvalid(
        Map.of("blocks", List.of(block("ROOT", component("x", null, 5, "g")))),
        "blocks[0].components[0].productId");
  }

  @Test
  void colorFormula_aProductAlreadyInTheRecordKeepsItsSavedName() {
    Map<String, Object> previous =
        Map.of(
            "blocks",
            List.of(
                block(
                    "ROOT",
                    Map.of(
                        "productId",
                        8L,
                        "name",
                        "Nombre de entonces",
                        "quantity",
                        5,
                        "unit",
                        "g"))));
    Map<String, Object> out =
        TechnicalEntrySchema.validate(
            TechnicalTemplate.COLOR,
            Map.of("blocks", List.of(block("ROOT", component(8L, null, 6, "g")))),
            CATALOG,
            previous);
    Map<?, ?> c =
        (Map<?, ?>)
            ((List<?>) ((Map<?, ?>) ((List<?>) out.get("blocks")).get(0)).get("components")).get(0);
    assertThat(c.get("name"))
        .isEqualTo("Nombre de entonces"); // renamed/deactivated since: the snapshot stays
  }

  @Test
  void colorFormula_oxidizerAndPoseRules() {
    java.util.function.Function<Map<String, Object>, Map<String, Object>> withOxidizer =
        ox -> {
          Map<String, Object> b = block("ROOT");
          b.put("oxidizer", ox);
          return Map.of("blocks", List.of(b));
        };
    assertColorInvalid(
        withOxidizer.apply(Map.of("volume", 15, "quantity", 10, "unit", "ml")),
        "blocks[0].oxidizer.volume");
    assertColorInvalid(
        withOxidizer.apply(Map.of("volume", "OTHER", "quantity", 10, "unit", "ml")),
        "blocks[0].oxidizer.volumeOther");
    colorOk(
        withOxidizer.apply(
            Map.of("volume", "OTHER", "volumeOther", "5", "quantity", 10, "unit", "ml")));
    assertColorInvalid(
        withOxidizer.apply(Map.of("volume", 20, "quantity", 0, "unit", "ml")),
        "blocks[0].oxidizer.quantity");
    assertColorInvalid(
        withOxidizer.apply(Map.of("volume", 20, "quantity", 10, "unit", "l")),
        "blocks[0].oxidizer.unit");
    assertColorInvalid(
        withOxidizer.apply(
            Map.of("volume", 20, "quantity", 10, "unit", "ml", "ratio", "r".repeat(21))),
        "blocks[0].oxidizer.ratio");

    for (int minutes : new int[] {0, 240}) {
      Map<String, Object> b = block("ROOT");
      b.put("poseMinutes", minutes);
      colorOk(Map.of("blocks", List.of(b)));
    }
    for (Object bad : new Object[] {-1, 241, 12.5, "30"}) {
      Map<String, Object> b = block("ROOT");
      b.put("poseMinutes", bad);
      assertColorInvalid(Map.of("blocks", List.of(b)), "blocks[0].poseMinutes");
    }
  }

  @Test
  void libreHasNoFormulaBlocks() {
    assertInvalid(TechnicalTemplate.LIBRE, Map.of("blocks", List.of()), "blocks");
  }
}
