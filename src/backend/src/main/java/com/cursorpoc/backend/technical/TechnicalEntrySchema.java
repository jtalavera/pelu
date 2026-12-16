package com.cursorpoc.backend.technical;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * HU-FTE-01 criterio 9: the server-side schema of each template (types, ranges and lengths). The
 * values come back normalized — strings trimmed, blank ones dropped — and anything outside the
 * schema (an unknown field, a wrong type, a value too long or out of range) is {@code 400
 * TECHNICAL_ENTRY_INVALID} naming the field. Every template carries {@code generalNotes} (≤ 1000).
 *
 * <p>Version 1: Color carries the general data of HU-FTE-02 (technique, result, rating) and, since
 * B2, up to {@value #MAX_BLOCKS} formula blocks by zone, each with up to {@value #MAX_COMPONENTS}
 * components (catalog product with a name snapshot, or free text), an oxidizer and a pose time.
 * Libre has free notes (≤ 2000). Barbería, Uñas, Tratamiento and Spa (B5) are flat: text, a closed
 * list or a whole number per field (see {@code SIMPLE}). The new Color fields are optional, so the
 * records saved before B2 stay valid under the same version.
 */
public final class TechnicalEntrySchema {

  public static final int VERSION = 1;
  static final int GENERAL_NOTES_MAX = 1000;
  public static final int MAX_BLOCKS = 4;
  public static final int MAX_COMPONENTS = 6;
  static final Set<String> ZONES = Set.of("ROOT", "LENGTHS", "ENDS", "TONER", "OTHER");
  static final Set<String> UNITS = Set.of("g", "ml");
  static final Set<String> VOLUMES = Set.of("10", "20", "30", "40", "OTHER");
  private static final BigDecimal QUANTITY_MAX = BigDecimal.valueOf(1000);

  /** What the schema needs of the catalog: a product of the salon, and its current state. */
  public interface ProductLookup {

    /**
     * The product {@code id} of the salon, or {@code null} if it is not a PRODUCT of this salon.
     */
    ProductRef find(long id);
  }

  /** A catalog product: its current name and whether it can still be picked. */
  public record ProductRef(long id, String name, boolean active) {}

  /** A lookup that knows no product: any {@code productId} is invalid. */
  static final ProductLookup NO_PRODUCTS = id -> null;

  private TechnicalEntrySchema() {}

  /** {@link #validate(TechnicalTemplate, Map, ProductLookup, Map)} with no catalog and no past. */
  public static Map<String, Object> validate(TechnicalTemplate template, Map<String, Object> raw) {
    return validate(template, raw, NO_PRODUCTS, Map.of());
  }

  /**
   * Normalizes {@code raw} against the template, or throws {@link TechnicalEntryInvalidException}.
   * {@code previous} are the values already saved in the same record: a product that was already
   * there keeps the name it was saved with (the snapshot), even if it was renamed or deactivated.
   */
  public static Map<String, Object> validate(
      TechnicalTemplate template,
      Map<String, Object> raw,
      ProductLookup products,
      Map<String, Object> previous) {
    if (!template.isAvailable()) {
      throw new TechnicalEntryInvalidException("template");
    }
    Map<String, Object> input = raw == null ? Map.of() : raw;
    Set<String> allowed =
        switch (template) {
          case COLOR -> Set.of("technique", "result", "rating", "blocks", "generalNotes");
          case LIBRE -> Set.of("notes", "generalNotes");
          default -> {
            Set<String> keys = new java.util.HashSet<>(SIMPLE.get(template).keySet());
            keys.add("generalNotes");
            yield keys;
          }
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
        blocks(input, out, products, snapshots(previous));
      }
      case LIBRE -> text(input, out, "notes", 2000);
      default -> simple(template, input, out);
    }
    text(input, out, "generalNotes", GENERAL_NOTES_MAX);
    return out;
  }

  // ── Barbería, Uñas, Tratamiento y Spa (B5): flat fields of the HU-FTE-01 table ──────────────

  /** A field of a flat template: free text up to {@code max}, a closed list, or a whole number. */
  private sealed interface Spec permits Text, Choice, Whole {}

  private record Text(int max) implements Spec {}

  private record Choice(Set<String> options) implements Spec {}

  private record Whole(int min, int max) implements Spec {}

  /** The options of the closed lists, as the screen draws them (the keys of the locale files). */
  public static final Set<String> FADES = Set.of("NONE", "LOW", "MEDIUM", "HIGH", "OTHER");

  public static final Set<String> NAIL_SYSTEMS =
      Set.of("POLISH", "SEMI_PERMANENT", "GEL", "ACRYLIC", "OTHER");
  public static final Set<String> PRESSURES = Set.of("SOFT", "MEDIUM", "FIRM");

  private static final Map<TechnicalTemplate, Map<String, Spec>> SIMPLE =
      Map.of(
          TechnicalTemplate.BARBERIA,
          fields(
              "comb", new Text(20),
              "fade", new Choice(FADES),
              "topLength", new Text(40),
              "beard", new Text(60),
              "products", new Text(120),
              "notes", new Text(500)),
          TechnicalTemplate.UNAS,
          fields(
              "system", new Choice(NAIL_SYSTEMS),
              "shape", new Text(40),
              "length", new Text(40),
              "colorBrand", new Text(80),
              "design", new Text(120),
              "touchUpWeeks", new Whole(1, 12),
              "notes", new Text(500)),
          TechnicalTemplate.TRATAMIENTO,
          fields(
              "product", new Text(80),
              "poseMinutes", new Whole(0, 240),
              "temperature", new Text(20),
              "notes", new Text(500)),
          TechnicalTemplate.SPA,
          fields(
              "zone", new Text(80),
              "method", new Text(80),
              "pressure", new Choice(PRESSURES),
              "products", new Text(120),
              "contraindications", new Text(200),
              "notes", new Text(500)));

  private static Map<String, Spec> fields(Object... pairs) {
    Map<String, Spec> out = new LinkedHashMap<>();
    for (int i = 0; i < pairs.length; i += 2) {
      out.put((String) pairs[i], (Spec) pairs[i + 1]);
    }
    return out;
  }

  private static void simple(
      TechnicalTemplate template, Map<String, Object> in, Map<String, Object> out) {
    for (Map.Entry<String, Spec> e : SIMPLE.get(template).entrySet()) {
      String key = e.getKey();
      switch (e.getValue()) {
        case Text t -> text(in, out, key, t.max());
        case Choice c -> {
          Object v = in.get(key);
          if (v != null) {
            if (!(v instanceof String o) || !c.options().contains(o)) {
              throw new TechnicalEntryInvalidException(key);
            }
            out.put(key, o);
          }
        }
        case Whole w -> {
          Object v = in.get(key);
          if (v != null) {
            if (!(v instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue())) {
              throw new TechnicalEntryInvalidException(key);
            }
            int i = n.intValue();
            if (i < w.min() || i > w.max()) {
              throw new TechnicalEntryInvalidException(key);
            }
            out.put(key, i);
          }
        }
      }
    }
  }

  private static void text(Map<String, Object> in, Map<String, Object> out, String key, int max) {
    text(in, out, key, max, "");
  }

  /** {@code prefix} is the path of the enclosing object, so a nested failure names its field. */
  private static void text(
      Map<String, Object> in, Map<String, Object> out, String key, int max, String prefix) {
    Object v = in.get(key);
    if (v == null) {
      return;
    }
    if (!(v instanceof String s)) {
      throw new TechnicalEntryInvalidException(prefix + key);
    }
    String t = s.trim();
    if (t.isEmpty()) {
      return;
    }
    if (t.length() > max) {
      throw new TechnicalEntryInvalidException(prefix + key);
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

  // ── Color: formula blocks (HU-FTE-02) ──────────────────────────────────────────────────────

  /** The product names saved in a record's values, by product id. */
  private static Map<Long, String> snapshots(Map<String, Object> previous) {
    Map<Long, String> out = new LinkedHashMap<>();
    if (previous != null && previous.get("blocks") instanceof List<?> blocks) {
      for (Object b : blocks) {
        if (b instanceof Map<?, ?> block && block.get("components") instanceof List<?> comps) {
          for (Object c : comps) {
            if (c instanceof Map<?, ?> comp
                && comp.get("productId") instanceof Number id
                && comp.get("name") instanceof String name) {
              out.put(id.longValue(), name);
            }
          }
        }
      }
    }
    return out;
  }

  private static void blocks(
      Map<String, Object> in,
      Map<String, Object> out,
      ProductLookup products,
      Map<Long, String> kept) {
    Object v = in.get("blocks");
    if (v == null) {
      return;
    }
    if (!(v instanceof List<?> list) || list.size() > MAX_BLOCKS) {
      throw new TechnicalEntryInvalidException("blocks");
    }
    List<Object> blocks = new ArrayList<>();
    for (int i = 0; i < list.size(); i++) {
      blocks.add(block(list.get(i), "blocks[" + i + "]", products, kept));
    }
    if (!blocks.isEmpty()) {
      out.put("blocks", blocks);
    }
  }

  private static Map<String, Object> block(
      Object raw, String path, ProductLookup products, Map<Long, String> kept) {
    Map<String, Object> in =
        object(raw, path, Set.of("zone", "zoneName", "components", "oxidizer", "poseMinutes"));
    Map<String, Object> out = new LinkedHashMap<>();
    Object zone = in.get("zone");
    if (!(zone instanceof String z) || !ZONES.contains(z)) {
      throw new TechnicalEntryInvalidException(path + ".zone");
    }
    out.put("zone", z);
    if ("OTHER".equals(z)) {
      Map<String, Object> name = new LinkedHashMap<>();
      text(in, name, "zoneName", 40, path + ".");
      if (!name.containsKey("zoneName")) {
        throw new TechnicalEntryInvalidException(path + ".zoneName");
      }
      out.putAll(name);
    } else if (in.get("zoneName") != null) {
      throw new TechnicalEntryInvalidException(path + ".zoneName");
    }
    Object comps = in.get("components");
    if (comps != null) {
      if (!(comps instanceof List<?> list) || list.size() > MAX_COMPONENTS) {
        throw new TechnicalEntryInvalidException(path + ".components");
      }
      List<Object> components = new ArrayList<>();
      for (int i = 0; i < list.size(); i++) {
        components.add(component(list.get(i), path + ".components[" + i + "]", products, kept));
      }
      if (!components.isEmpty()) {
        out.put("components", components);
      }
    }
    if (in.get("oxidizer") != null) {
      out.put("oxidizer", oxidizer(in.get("oxidizer"), path + ".oxidizer"));
    }
    Object pose = in.get("poseMinutes");
    if (pose != null) {
      if (!(pose instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue())) {
        throw new TechnicalEntryInvalidException(path + ".poseMinutes");
      }
      int minutes = n.intValue();
      if (minutes < 0 || minutes > 240) {
        throw new TechnicalEntryInvalidException(path + ".poseMinutes");
      }
      out.put("poseMinutes", minutes);
    }
    return out;
  }

  private static Map<String, Object> component(
      Object raw, String path, ProductLookup products, Map<Long, String> kept) {
    Map<String, Object> in =
        object(raw, path, Set.of("productId", "name", "tone", "quantity", "unit"));
    Map<String, Object> out = new LinkedHashMap<>();
    Object productId = in.get("productId");
    if (productId != null) {
      if (!(productId instanceof Number n) || n.doubleValue() != Math.rint(n.doubleValue())) {
        throw new TechnicalEntryInvalidException(path + ".productId");
      }
      long id = n.longValue();
      ProductRef product = products.find(id);
      String snapshot = kept.get(id);
      // A product already in this record keeps its saved name; a new one must be active.
      if (product == null || (snapshot == null && !product.active())) {
        throw new TechnicalEntryInvalidException(path + ".productId");
      }
      out.put("productId", id);
      out.put("name", snapshot != null ? snapshot : product.name());
    } else {
      text(in, out, "name", 80, path + ".");
      if (!out.containsKey("name")) {
        throw new TechnicalEntryInvalidException(path + ".name");
      }
    }
    text(in, out, "tone", 40, path + ".");
    out.put("quantity", quantity(in.get("quantity"), path + ".quantity"));
    out.put("unit", unit(in.get("unit"), path + ".unit"));
    return out;
  }

  private static Map<String, Object> oxidizer(Object raw, String path) {
    Map<String, Object> in =
        object(raw, path, Set.of("volume", "volumeOther", "quantity", "unit", "ratio"));
    Map<String, Object> out = new LinkedHashMap<>();
    Object volume = in.get("volume");
    String vol =
        volume instanceof Number n
            ? String.valueOf(n.intValue())
            : volume instanceof String s ? s : null;
    if (vol == null || !VOLUMES.contains(vol)) {
      throw new TechnicalEntryInvalidException(path + ".volume");
    }
    out.put("volume", vol);
    if ("OTHER".equals(vol)) {
      Map<String, Object> other = new LinkedHashMap<>();
      text(in, other, "volumeOther", 20, path + ".");
      if (!other.containsKey("volumeOther")) {
        throw new TechnicalEntryInvalidException(path + ".volumeOther");
      }
      out.putAll(other);
    } else if (in.get("volumeOther") != null) {
      throw new TechnicalEntryInvalidException(path + ".volumeOther");
    }
    out.put("quantity", quantity(in.get("quantity"), path + ".quantity"));
    out.put("unit", unit(in.get("unit"), path + ".unit"));
    text(in, out, "ratio", 20, path + ".");
    return out;
  }

  private static Map<String, Object> object(Object raw, String path, Set<String> allowed) {
    if (!(raw instanceof Map<?, ?> map)) {
      throw new TechnicalEntryInvalidException(path);
    }
    Map<String, Object> out = new LinkedHashMap<>();
    for (Map.Entry<?, ?> e : map.entrySet()) {
      if (!(e.getKey() instanceof String key) || !allowed.contains(key)) {
        throw new TechnicalEntryInvalidException(path + "." + e.getKey());
      }
      out.put(key, e.getValue());
    }
    return out;
  }

  /** An amount over 0 and up to 1000, rounded to two decimals. */
  private static Object quantity(Object v, String path) {
    if (!(v instanceof Number n)) {
      throw new TechnicalEntryInvalidException(path);
    }
    BigDecimal q;
    try {
      q = new BigDecimal(n.toString()).setScale(2, RoundingMode.HALF_UP);
    } catch (NumberFormatException e) {
      throw new TechnicalEntryInvalidException(path);
    }
    if (q.signum() <= 0 || q.compareTo(QUANTITY_MAX) > 0) {
      throw new TechnicalEntryInvalidException(path);
    }
    return q.stripTrailingZeros().scale() < 0 ? q.setScale(0) : q.stripTrailingZeros();
  }

  private static String unit(Object v, String path) {
    if (!(v instanceof String u) || !UNITS.contains(u)) {
      throw new TechnicalEntryInvalidException(path);
    }
    return u;
  }
}
