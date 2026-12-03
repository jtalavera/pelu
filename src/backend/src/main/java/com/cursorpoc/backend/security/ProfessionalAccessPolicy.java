package com.cursorpoc.backend.security;

import com.cursorpoc.backend.domain.enums.UserRole;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.function.Supplier;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.authorization.AuthorizationResult;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * HU-24 AC-11/12/13 + issue #38: deny-by-default for the {@code PROFESSIONAL} role. A logged-in
 * professional may only reach the endpoints the calendar, her own profile and her own commissions
 * need; every other authenticated route (cash, invoices, dashboards, tips, settings, clients
 * management, services management, Stock, …) answers 403 regardless of what the SPA shows.
 *
 * <p>Row-level rules (a professional only edits her own appointments) live in the controllers; this
 * policy only decides which routes are reachable at all. Any other role keeps the plain
 * "authenticated" rule — admin-only checks inside controllers still apply.
 */
public final class ProfessionalAccessPolicy
    implements AuthorizationManager<RequestAuthorizationContext> {

  private static final PathPatternRequestMatcher.Builder PATHS =
      PathPatternRequestMatcher.withDefaults();

  static final List<RequestMatcher> PROFESSIONAL_ALLOWED =
      List.of(
          // Own session / profile / guided tour.
          PATHS.matcher(HttpMethod.GET, "/api/me"),
          PATHS.matcher(HttpMethod.PUT, "/api/me/profile"),
          PATHS.matcher(HttpMethod.POST, "/api/me/change-password"),
          PATHS.matcher("/api/me/tour-state/**"),
          PATHS.matcher(HttpMethod.GET, "/api/feature-flags"),
          // Calendar: see every appointment, create/edit only her own (checked in the controller).
          PATHS.matcher(HttpMethod.GET, "/api/appointments"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}"),
          // HU-WAP-07: whether a notice went out (the controller hides the phone and the details).
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}/messages"),
          // RSV-01: what the calendar shades (own absences and closures, as «not available»).
          PATHS.matcher(HttpMethod.GET, "/api/calendar-blocks"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments"),
          PATHS.matcher(HttpMethod.PUT, "/api/appointments/{id:\\d+}"),
          PATHS.matcher(HttpMethod.PATCH, "/api/appointments/{id:\\d+}/status"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments/{id:\\d+}/service-record"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments/{id:\\d+}/service-record/assign"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}/service-record/candidates"),
          // Read-only catalogs the appointment form and the professional filter need.
          PATHS.matcher(HttpMethod.GET, "/api/professionals"),
          PATHS.matcher(HttpMethod.GET, "/api/professionals/options"),
          PATHS.matcher(HttpMethod.GET, "/api/services"),
          PATHS.matcher(HttpMethod.GET, "/api/clients"),
          // HU-68: the client's technical sheet (notes + color formula) — never the full profile.
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/technical-sheet"),
          PATHS.matcher(HttpMethod.PUT, "/api/clients/{id:\\d+}/technical-sheet"),
          // Épica B: the technical record of each visit (TECHNICAL_RECORD flag, enforced by
          // TechnicalRecordAccess; which rows she may edit is decided in the controller). The
          // salon's templates (/api/settings/technical-templates) stay administrator-only.
          PATHS.matcher(HttpMethod.GET, "/api/technical-record/access"),
          PATHS.matcher("/api/service-records/{id:\\d+}/technical-entries/**"),
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/technical-entries"),
          // HU-FTE-06: allergies, patch tests and alerts (health data; the settings stay
          // admin-only).
          PATHS.matcher("/api/clients/{id:\\d+}/allergies"),
          PATHS.matcher("/api/clients/{id:\\d+}/patch-tests/**"),
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/alerts"),
          // Inicio: open fichas of today, no money (the controller trims what she may see/change).
          PATHS.matcher(HttpMethod.GET, "/api/service-records"),
          PATHS.matcher(HttpMethod.GET, "/api/service-records/{id:\\d+}"),
          PATHS.matcher(HttpMethod.PUT, "/api/service-records/{id:\\d+}"),
          // HU-COM-07: own commissions (CommissionAccess still enforces own-data-only).
          PATHS.matcher(HttpMethod.GET, "/api/commissions/me"),
          PATHS.matcher(HttpMethod.GET, "/api/commissions/me/settlements/{id:\\d+}"),
          // Conversational assistant: read-only questions about her own salon (ASSISTANT_CHATBOT
          // flag, enforced by AssistantAccess). Deliberately NOT in PIN_SESSION_ALLOWED: a PIN
          // session has no real user row to own a conversation.
          PATHS.matcher("/api/assistant/**"));

  /**
   * HU-66: a PIN session on a shared device is calendar-only — no profile, password, commissions or
   * guided-tour state, even though the same professional reaches those with email + password.
   */
  static final List<RequestMatcher> PIN_SESSION_ALLOWED =
      List.of(
          PATHS.matcher(HttpMethod.GET, "/api/me"),
          PATHS.matcher(HttpMethod.GET, "/api/feature-flags"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}/messages"),
          PATHS.matcher(HttpMethod.GET, "/api/calendar-blocks"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments"),
          PATHS.matcher(HttpMethod.PUT, "/api/appointments/{id:\\d+}"),
          PATHS.matcher(HttpMethod.PATCH, "/api/appointments/{id:\\d+}/status"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments/{id:\\d+}/service-record"),
          PATHS.matcher(HttpMethod.POST, "/api/appointments/{id:\\d+}/service-record/assign"),
          PATHS.matcher(HttpMethod.GET, "/api/appointments/{id:\\d+}/service-record/candidates"),
          PATHS.matcher(HttpMethod.GET, "/api/professionals"),
          PATHS.matcher(HttpMethod.GET, "/api/professionals/options"),
          PATHS.matcher(HttpMethod.GET, "/api/services"),
          PATHS.matcher(HttpMethod.GET, "/api/clients"),
          // Inicio of the shared device: the same open fichas of today, without money.
          PATHS.matcher(HttpMethod.GET, "/api/service-records"),
          PATHS.matcher(HttpMethod.GET, "/api/service-records/{id:\\d+}"),
          PATHS.matcher(HttpMethod.PUT, "/api/service-records/{id:\\d+}"),
          // HU-68: the client's technical sheet (notes + color formula) — never the full profile.
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/technical-sheet"),
          PATHS.matcher(HttpMethod.PUT, "/api/clients/{id:\\d+}/technical-sheet"),
          // Épica B: the technical record also works from a shared device with a PIN session.
          PATHS.matcher(HttpMethod.GET, "/api/technical-record/access"),
          PATHS.matcher("/api/service-records/{id:\\d+}/technical-entries/**"),
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/technical-entries"),
          PATHS.matcher("/api/clients/{id:\\d+}/allergies"),
          PATHS.matcher("/api/clients/{id:\\d+}/patch-tests/**"),
          PATHS.matcher(HttpMethod.GET, "/api/clients/{id:\\d+}/alerts"));

  @Override
  public AuthorizationResult authorize(
      Supplier<? extends Authentication> authentication, RequestAuthorizationContext context) {
    Authentication auth = authentication.get();
    if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken) {
      return new AuthorizationDecision(false);
    }
    // Integration principals (Stock technical user) and every non-professional role keep the
    // plain "authenticated" rule.
    if (auth.getPrincipal() instanceof FemmeUserPrincipal principal
        && principal.getRole() == UserRole.PROFESSIONAL) {
      return new AuthorizationDecision(
          principal.isPinSession()
              ? matchesAny(PIN_SESSION_ALLOWED, context.getRequest())
              : isAllowedForProfessional(context.getRequest()));
    }
    return new AuthorizationDecision(true);
  }

  static boolean isAllowedForProfessional(HttpServletRequest request) {
    return matchesAny(PROFESSIONAL_ALLOWED, request);
  }

  private static boolean matchesAny(List<RequestMatcher> matchers, HttpServletRequest request) {
    for (RequestMatcher matcher : matchers) {
      if (matcher.matches(request)) {
        return true;
      }
    }
    return false;
  }
}
