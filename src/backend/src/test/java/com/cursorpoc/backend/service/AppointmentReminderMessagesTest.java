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

  @Test
  void spanish_deadlineSentence_namesTheDateAndTheTime() {
    String line =
        render(
            "email.appointmentReminder.deadline",
            Locale.forLanguageTag("es-PY"),
            "20/12/2026",
            "02:00");

    assertThat(line)
        .contains("hasta el 20/12/2026 a las 02:00")
        .contains("reprogramar o cancelar")
        .contains("contactá al salón");
  }

  @Test
  void spanish_bothBodiesShowTheLinkAndTheDeadlineLine() {
    Locale es = Locale.forLanguageTag("es-PY");
    String line = render("email.appointmentReminder.deadline", es, "20/12/2026", "02:00");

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
        render("email.appointmentReminder.deadline", Locale.ENGLISH, "20/12/2026", "02:00");

    assertThat(line).contains("until 20/12/2026 at 02:00").contains("contact the salon");
    assertThat(body("email.appointmentReminder.bodyConfirm", Locale.ENGLISH, line))
        .contains(LINK)
        .contains(line);
    assertThat(render("email.appointmentReminder.deadlinePassed", Locale.ENGLISH))
        .contains("has passed");
  }
}
