package com.cursorpoc.backend.migration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * Guard for a failure the H2 tests cannot see: Flyway migrations run only against a real SQL Server
 * (tests and e2e use {@code create-drop}), so a migration that names a table that does not exist
 * (V115 said {@code salon_services}; the table is {@code services}) is found only when the deploy
 * fails to boot. Every table a migration alters or points a foreign key at must be created by some
 * migration, so a typo fails here, in the pull request.
 */
class MigrationTableReferencesTest {

  private static final Path MIGRATIONS = Paths.get("src/main/resources/db/migration");

  private static final Pattern CREATE =
      Pattern.compile("CREATE\\s+TABLE\\s+\\[?(?:dbo\\.)?\\[?(\\w+)\\]?", Pattern.CASE_INSENSITIVE);
  private static final Pattern ALTER =
      Pattern.compile("ALTER\\s+TABLE\\s+\\[?(?:dbo\\.)?\\[?(\\w+)\\]?", Pattern.CASE_INSENSITIVE);
  private static final Pattern REFERENCES =
      Pattern.compile(
          "REFERENCES\\s+\\[?(?:dbo\\.)?\\[?(\\w+)\\]?\\s*\\(", Pattern.CASE_INSENSITIVE);
  private static final Pattern COL_LENGTH =
      Pattern.compile("COL_LENGTH\\s*\\(\\s*N?'(?:dbo\\.)?(\\w+)'", Pattern.CASE_INSENSITIVE);

  /** The SQL without its comments (a comment may say «ALTER TABLE above»). */
  private static String read(Path p) {
    try {
      return Files.readString(p, StandardCharsets.UTF_8)
          .replaceAll("(?s)/\\*.*?\\*/", " ")
          .replaceAll("--[^\\r\\n]*", " ");
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  private static Set<String> found(Pattern pattern, String sql) {
    Set<String> out = new TreeSet<>();
    Matcher m = pattern.matcher(sql);
    while (m.find()) {
      out.add(m.group(1).toLowerCase(Locale.ROOT));
    }
    return out;
  }

  @Test
  void everyTableAMigrationAltersOrReferencesIsCreatedByAMigration() throws IOException {
    Set<String> created = new TreeSet<>();
    Set<String> problems = new TreeSet<>();
    try (Stream<Path> files = Files.list(MIGRATIONS)) {
      for (Path p : files.filter(f -> f.getFileName().toString().endsWith(".sql")).toList()) {
        created.addAll(found(CREATE, read(p)));
      }
    }
    try (Stream<Path> files = Files.list(MIGRATIONS)) {
      for (Path p :
          files.filter(f -> f.getFileName().toString().endsWith(".sql")).sorted().toList()) {
        String sql = read(p);
        for (Pattern pattern : new Pattern[] {ALTER, REFERENCES, COL_LENGTH}) {
          for (String table : found(pattern, sql)) {
            if (!created.contains(table)) {
              problems.add(p.getFileName() + " → " + table);
            }
          }
        }
      }
    }
    assertThat(problems)
        .as(
            "tables named by a migration that no migration creates (typo? the entity's @Table name is not always the class name)")
        .isEmpty();
  }
}
