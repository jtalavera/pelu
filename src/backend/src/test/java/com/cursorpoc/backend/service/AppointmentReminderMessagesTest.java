package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Locale;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.ResourceBundleMessageSource;

/**
 * The real text of the reminder emails that carry the client's link (HU-104), with the salon's
 * deadline to cancel or move the turno (HU-108): rendered from the shipped bundles, in both
 * languages. The e2e suite never sees an email body, so this is where the wording is pinned.
 */
class AppointmentReminderMessagesTest {

  private static final String LINK = "https://app.example.com/r/demo/turno/abc.def";

  private ResourceBundleMessageSource messages;

  @BeforeEach
  void setUp() {
    messages = new ResourceBundleMessageSource();
    messages.setBasename("messages");
    messages.setDefaultEncoding("UTF-8");
    messages.setFallbackToSystemLocale(false);
  }

  private String render(String key, Locale locale, Object... args) {
    return messages.getMessage(key, args, locale);
  }

  private String body(String key, Locale locale, String deadlineLine) {
    return render(
        key,
        locale,
        "Maria",
        "Demo Salon",
        "20/12/2026",
        "14:00",
        "Corte",
        "Ana",
        LINK,
        deadlineLine);
  }

  private static final Locale ES = Locale.forLanguageTag("es-PY");

  private String dayPart(String key, Locale locale) {
    return render("email.appointmentReminder.dayPart." + key, locale);
  }

  @Test
  void spanish_deadlineSentence_namesTheWeekdayTheTwentyFourHourClockTheDayPartAndTheHoursBefore() {
    String line =
        render(
            "email.appointmentReminder.deadline",
            ES,
            "domingo 21/12/2026",
            "02:00",
            dayPart("dawn", ES),
            12L);

    assertThat(line)
        .contains(
            "hasta el domingo 21/12/2026 a las 02:00 hs de la madrugada (12 horas antes de tu turno)")
        .contains("reprogramar o cancelar")
        .contains("contactá al salón");
  }

  @Test
  void spanish_oneHourBeforeIsSingular() {
    String line =
        render(
            "email.appointmentReminder.deadline",
            ES,
            "lunes 22/12/2026",
            "13:00",
            dayPart("afternoon", ES),
            1L);

    assertThat(line).contains("a las 13:00 hs de la tarde (1 hora antes de tu turno)");
  }

  @Test
  void spanish_aDeadlineAtTheStartOfTheTurnoSaysSo() {
    String line =
        render(
            "email.appointmentReminder.deadlineAtStart",
            ES,
            "lunes 22/12/2026",
            "14:00",
            dayPart("afternoon", ES));

    assertThat(line)
        .contains("a las 14:00 hs de la tarde, cuando empieza tu turno")
        .doesNotContain("horas antes");
  }

  @Test
  void spanish_everyPartOfTheDayHasItsWords() {
    assertThat(dayPart("dawn", ES)).isEqualTo("de la madrugada");
    assertThat(dayPart("morning", ES)).isEqualTo("de la mañana");
    assertThat(dayPart("afternoon", ES)).isEqualTo("de la tarde");
    assertThat(dayPart("night", ES)).isEqualTo("de la noche");
  }

  @Test
  void spanish_bothBodiesShowTheLinkAndTheDeadlineLine() {
    Locale es = ES;
    String line =
        render(
            "email.appointmentReminder.deadline",
            es,
            "domingo 21/12/2026",
            "02:00",
            dayPart("dawn", es),
            12L);

    for (String key :
        new String[] {
          "email.appointmentReminder.bodyConfirm", "email.appointmentReminder.bodyManage"
        }) {
      assertThat(body(key, es, line)).contains(LINK).contains(line).doesNotContain("{7}");
    }
  }

  @Test
  void spanish_aDeadlineThatAlreadyPassedSaysSo() {
    String line =
        render("email.appointmentReminder.deadlinePassed", Locale.forLanguageTag("es-PY"));

    assertThat(line).contains("Ya pasó el plazo").contains("contactá al salón");
  }

  @Test
  void english_bodiesAndSentencesAreTranslated() {
    String line =
        render(
            "email.appointmentReminder.deadline",
            Locale.ENGLISH,
            "Sunday 21/12/2026",
            "02:00",
            dayPart("dawn", Locale.ENGLISH),
            12L);

    assertThat(line)
        .contains("until Sunday 21/12/2026 at 02:00 in the early morning (12 hours before")
        .contains("contact the salon");
    assertThat(body("email.appointmentReminder.bodyConfirm", Locale.ENGLISH, line))
        .contains(LINK)
        .contains(line);
    assertThat(render("email.appointmentReminder.deadlinePassed", Locale.ENGLISH))
        .contains("has passed");
  }
}
