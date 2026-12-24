import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ACCESS_TOKEN_STORAGE_KEY } from "../api/baseUrl";
import { onSessionExpired } from "../auth/sessionExpired";
import { useSessionRefresh } from "../auth/useSessionRefresh";
import { useIdleLogout } from "../auth/useIdleLogout";
import { useThemeContext } from "../context/ThemeContext";
import { persistLanguage, type SupportedLanguage } from "../i18n/languagePreference";
import { FeatureFlagProvider, useFeatureFlag } from "../hooks/useFeatureFlags";
import { useBookingRequestCount } from "../hooks/useBookingRequestCount";
import { TechnicalChargeGateHost } from "../components/TechnicalChargeGateHost";
import { useMe } from "../hooks/useMe";
import { useTenantSkin } from "../hooks/useTenantSkin";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useTruncatedTextTooltip } from "../hooks/useTruncatedTextTooltip";
import { endSession, isPinSession, signedOutPath } from "../auth/sharedDevice";
import { UserProfileModal } from "../components/UserProfileModal";
import { useTourContext } from "../tour/TourContext";
import { TourJoyride } from "../tour/TourJoyride";
import { translateApiError } from "../api/parseApiErrorMessage";
import { onBroadcastLogout } from "../auth/sessionBroadcast";
import { openStockInNewTab, stockSpaBaseUrl } from "../stock/openStock";
import { Alert, Button, FlowbitLogo } from "@design-system";
import { AssistantProvider } from "../assistant/AssistantContext";
import { AssistantButton } from "../components/assistant/AssistantButton";
import { AssistantPanel, ASSISTANT_PANEL_WIDTH, useAssistantDocked } from "../components/assistant/AssistantPanel";
import { TOPBAR_HEIGHT } from "./layoutConstants";

function getInitials(email: string): string {
  const parts = email.split("@")[0].split(/[._-]/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return email.slice(0, 2).toUpperCase();
}

// HU-41 follow-up: prefer the user's real name (invited ADMIN's full name, or a professional's
// ficha name) for the avatar initials; fall back to the email-derived initials.
function getInitialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return "?";
}

function SectionLabel({ label }: { label: string }) {
  return (
    <span
      style={{
        display: "block",
        fontSize: 9,
        fontWeight: 500,
        letterSpacing: "0.08em",
        color: "var(--color-ink-3)",
        textTransform: "uppercase",
        padding: "8px 10px 4px",
        marginTop: 4,
      }}
    >
      {label}
    </span>
  );
}

/**
 * Below the `lg` breakpoint (phones and tablets) the sidebar is an off-canvas drawer used by touch:
 * its items grow to the 44px minimum touch target.
 */
const DrawerNavContext = createContext(false);

/** Fixed topbar height (px); the sidebar and main content are offset by it. */

function SideNavItem({
  to,
  end,
  label,
  icon,
  tourId,
  badge,
}: {
  to: string;
  end?: boolean;
  label: string;
  icon: React.ReactNode;
  tourId?: string;
  /** RSV-07: a counter at the right of the label (hidden when 0 or missing). */
  badge?: number;
}) {
  const inDrawer = useContext(DrawerNavContext);
  const { t } = useTranslation();
  return (
    <div data-tour={tourId}>
    <NavLink
      to={to}
      end={end}
      style={({ isActive }) => ({
        padding: "8px 10px",
        minHeight: inDrawer ? 44 : undefined,
        fontSize: inDrawer ? 14 : 13,
        borderRadius: "var(--radius-pill)",
        color: isActive ? "var(--color-on-primary)" : "var(--color-ink-2)",
        fontWeight: isActive ? 700 : 600,
        background: isActive ? "var(--color-rose)" : "transparent",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 9,
        textDecoration: "none",
      })}
      onMouseEnter={(e) => {
        const el = e.currentTarget as HTMLAnchorElement;
        if (el.getAttribute("aria-current") !== "page") el.style.background = "var(--color-rose-lt)";
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget as HTMLAnchorElement;
        if (el.getAttribute("aria-current") !== "page") el.style.background = "";
      }}
    >
      {icon}
      {label}
      {badge ? (
        <span
          data-testid="nav-requests-badge"
          aria-label={t("femme.onlineRequests.menuCount", { count: badge })}
          style={{
            marginLeft: "auto",
            minWidth: 20,
            padding: "0 6px",
            borderRadius: 999,
            background: "var(--color-warning)",
            color: "var(--color-on-primary)",
            fontSize: 12,
            fontWeight: 800,
            textAlign: "center",
            lineHeight: "20px",
          }}
        >
          {badge}
        </span>
      ) : null}
    </NavLink>
    </div>
  );
}

/** Phone-only bottom bar: Home and Calendar one tap away, "More" opens the full menu drawer. */
function BottomNavLink({ to, end, label, icon }: { to: string; end?: boolean; label: string; icon: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold no-underline ${
          isActive ? "bg-primary-lt text-primary" : "text-ink-3"
        }`
      }
    >
      <span aria-hidden="true" className="flex h-5 items-center [&>svg]:size-5">
        {icon}
      </span>
      {label}
    </NavLink>
  );
}

const DashboardIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
    <rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" />
  </svg>
);

const TodayIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="5" width="16" height="16" rx="2" />
    <path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4" />
  </svg>
);

const CalendarIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);

const DashboardsIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" />
    <line x1="6" y1="20" x2="6" y2="14" />
  </svg>
);

const ServicesIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  </svg>
);



const ClientsIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
  </svg>
);

const BillingIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" />
  </svg>
);

const ServiceRecordIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="9" y1="13" x2="15" y2="13" /><line x1="9" y1="17" x2="15" y2="17" />
  </svg>
);

const PropinasIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="6" />
    <path d="M12 5.5v5M10 8.7c0 .7.7 1.3 2 1.3s2-.6 2-1.3-.7-1-2-1.3-2-.6-2-1.3.7-1.3 2-1.3 2 .6 2 1.3" />
    <path d="M8.5 13.5 4 20l4-1 1.5 3.5 2.5-6M15.5 13.5 20 20l-4-1-1.5 3.5-2.5-6" />
  </svg>
);

const CommissionsIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="19" y1="5" x2="5" y2="19" />
    <circle cx="6.5" cy="6.5" r="2.5" />
    <circle cx="17.5" cy="17.5" r="2.5" />
  </svg>
);

const SettingsIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const StockIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
    <polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" />
  </svg>
);

/**
 * HU-65: "Stock" opens control-stock in a new tab, already signed in, with the same theme and
 * language. A button (not a NavLink): it never navigates this tab.
 */
function StockNavButton({ theme, lang }: { theme: "light" | "dark"; lang: string }) {
  const { t } = useTranslation();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setError(null);
    setOpening(true);
    try {
      await openStockInNewTab({ theme, lang });
    } catch (e) {
      setError(translateApiError(e, t, "femme.stock.openError"));
    } finally {
      setOpening(false);
    }
  }

  return (
    <div data-tour="nav-stock">
      <button
        type="button"
        data-testid="nav-stock"
        onClick={() => void onClick()}
        disabled={opening}
        aria-label={t("femme.nav.stockAria")}
        title={t("femme.nav.stockAria")}
        style={{
          padding: "8px 10px",
          minHeight: 32,
          borderRadius: "var(--radius-md)",
          fontSize: 12,
          color: "var(--color-ink-2)",
          background: "transparent",
          border: "none",
          cursor: opening ? "progress" : "pointer",
          display: "flex",
          alignItems: "center",
          gap: 9,
          width: "100%",
          textAlign: "left",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--color-stone)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "transparent";
        }}
      >
        <StockIcon />
        <span style={{ flex: 1 }}>{t("femme.nav.stock")}</span>
        <span aria-hidden="true" style={{ fontSize: 10, color: "var(--color-ink-3)" }}>
          ↗
        </span>
      </button>
      {error && (
        <p
          role="alert"
          data-testid="nav-stock-error"
          className="text-danger"
          style={{ fontSize: 11, padding: "2px 10px" }}
        >
          {error}
        </p>
      )}
    </div>
  );
}

const BellIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);


interface MenuItemProps {
  onClick: () => void;
  icon: ReactNode;
  label: string;
  color: string;
  hoverBg: string;
}

function MenuItem({ onClick, icon, label, color, hoverBg }: MenuItemProps) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      role="menuitem"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        padding: "10px 14px",
        cursor: "pointer",
        fontSize: 13,
        color,
        display: "flex",
        alignItems: "center",
        gap: 10,
        background: hovered ? hoverBg : "transparent",
        transition: "background 0.12s",
      }}
    >
      <span style={{ color, display: "flex", alignItems: "center" }}>{icon}</span>
      {label}
    </div>
  );
}

/** HU-66 criterion 20: a PIN session goes back to the picker after 5 minutes without activity. */
const PIN_SESSION_IDLE_MS = 5 * 60 * 1000;

export function AppShell() {
  return (
    <FeatureFlagProvider>
      <AssistantProvider>
        <AppShellInner />
      </AssistantProvider>
    </FeatureFlagProvider>
  );
}

function AppShellInner() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { me } = useMe();
  useTenantSkin(me?.skin);
  const { theme, toggle } = useThemeContext();
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  // HU-65: the first sidebar item driven by a flag — only when the tenant has Stock and this build
  // knows where the Stock SPA lives.
  const stockEnabled = useFeatureFlag("STOCK_MODULE") && stockSpaBaseUrl() !== "";
  // HU-COM-11: commissions module, enabled per tier / tenant by the platform admin.
  const commissionsEnabled = useFeatureFlag("COMMISSIONS");
  // RSV-07: online requests waiting for the administrator's answer, as a counter on «Hoy».
  const bookingFlag = useFeatureFlag("ONLINE_BOOKING");
  const requestCount = useBookingRequestCount(bookingFlag && me?.role !== "PROFESSIONAL");
  const { clearTour, startTour, tourKey, seenVersion, hasSeenTour } = useTourContext();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<"profile" | "password">("profile");
  // Phones and tablets (< 1024px): the sidebar becomes a drawer opened from the topbar.
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const isPhone = !useMediaQuery("(min-width: 640px)");
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  useSessionRefresh(true, () => logout("expired"));
  // HU-66: a PIN session on a shared device is calendar-only and ends after 5 idle minutes.
  const pinMode = isPinSession();
  // Conversational assistant: on desktop its panel docks to the right and pushes the content.
  const assistantDocked = useAssistantDocked();
  useIdleLogout(true, () => logout("idle"), pinMode ? PIN_SESSION_IDLE_MS : undefined);

  // HU-141: names cut with «…» are underlined and show in full in a bubble (long press on touch screens).
  useTruncatedTextTooltip();

  // HU-65: signing out of Stock signs out of Femme too (broadcast by /login?reason=stock_logout).
  useEffect(() => onBroadcastLogout(() => logout("stock_logout")), []);

  useEffect(() => {
    return () => {
      clearTour();
    };
  }, [clearTour]);

  // Close the drawer after navigating, and whenever the layout goes back to desktop.
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname, isDesktop]);

  useEffect(() => {
    if (!navOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setNavOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    if (userMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [userMenuOpen]);

  const currentLang: SupportedLanguage = i18n.resolvedLanguage?.startsWith("es") ? "es" : "en";

  function logout(reason?: "idle" | "expired" | "stock_logout") {
    endSession();
    // HU-66: on a shared device, signing out (or "Cambiar de profesional") returns to the picker.
    navigate(signedOutPath(), { replace: true, state: reason ? { reason } : undefined });
  }

  // A call that finds the session dead (it expired while the tab slept) ends it like the refresh does.
  useEffect(() => onSessionExpired(() => logout("expired")));

  /**
   * Issue #310: closes the impersonation tab (it was opened by script, so the browser allows it);
   * if it stays open anyway, the impersonation session is still ended and the tab goes to /login.
   */
  function endImpersonation() {
    sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    window.close();
    navigate("/login", { replace: true });
  }

  function switchLang(lang: SupportedLanguage) {
    persistLanguage(lang);
    void i18n.changeLanguage(lang);
  }

  const email = me?.email ?? "";
  const fullName = me?.fullName?.trim() ?? "";
  const displayName = fullName || email.split("@")[0];
  const initials = fullName
    ? getInitialsFromName(fullName)
    : email
      ? getInitials(email)
      : "?";
  const isProfessional = me?.role === "PROFESSIONAL";
  const isImpersonation = me?.impersonation === true;
  // Theme + language: in the topbar on tablets/desktop, inside the drawer on phones (room for 44px targets).
  // `onBar` = rendered on the (teal / tinta) topbar vs. on the sidebar surface.
  const themeToggleFor = (onBar: boolean) => (
    <button
      data-tour="topbar-theme"
      type="button"
      onClick={toggle}
      title={
        theme === "dark"
          ? t("designSystem.theme.switchToLight")
          : t("designSystem.theme.switchToDark")
      }
      aria-label={
        theme === "dark"
          ? t("designSystem.theme.switchToLight")
          : t("designSystem.theme.switchToDark")
      }
      style={{
        width: isPhone ? 44 : 32,
        height: isPhone ? 44 : 32,
        borderRadius: "var(--radius-pill)",
        border: onBar ? "1px solid transparent" : "var(--border-default)",
        background: onBar ? "var(--topbar-ctl)" : "var(--color-stone)",
        color: onBar ? "var(--topbar-fg)" : "var(--color-ink-2)",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 15,
        flexShrink: 0,
        transition: "background 0.15s",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = onBar ? "var(--topbar-ctl-hover)" : "var(--color-stone-md)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = onBar ? "var(--topbar-ctl)" : "var(--color-stone)";
      }}
    >
      {theme === "dark" ? "☀️" : "🌙"}
    </button>
  );
  const languageSwitchFor = (onBar: boolean) => (
    <div data-tour="topbar-lang" role="group" aria-label={t("language.label")} style={{ display: "flex", gap: 4 }}>
      {(["en", "es"] as SupportedLanguage[]).map((lang) => {
        const selected = currentLang === lang;
        return (
          <button
            key={lang}
            type="button"
            onClick={() => switchLang(lang)}
            aria-pressed={selected}
            style={{
              padding: isPhone ? "0 14px" : "2px 10px",
              minHeight: isPhone ? 44 : undefined,
              borderRadius: "var(--radius-pill)",
              fontSize: isPhone ? 13 : 11,
              fontWeight: 700,
              cursor: "pointer",
              border: onBar
                ? selected
                  ? "1px solid transparent"
                  : "1px solid var(--topbar-ctl-hover)"
                : selected
                  ? "1px solid var(--color-rose-md)"
                  : "var(--border-default)",
              background: onBar
                ? selected
                  ? "var(--topbar-fg)"
                  : "transparent"
                : selected
                  ? "var(--color-rose-lt)"
                  : "transparent",
              color: onBar
                ? selected
                  ? "var(--topbar-sel-fg)"
                  : "var(--topbar-fg)"
                : selected
                  ? "var(--color-rose-dk)"
                  : "var(--color-ink-3)",
            }}
          >
            {lang.toUpperCase()}
          </button>
        );
      })}
    </div>
  );

  return (
    <div>
      {/* ── TOPBAR ── */}
      <header
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: TOPBAR_HEIGHT,
          zIndex: 100,
          background: "var(--topbar-bg)",
          color: "var(--topbar-fg)",
          borderBottom: "var(--topbar-border)",
          display: "flex",
          alignItems: "center",
          padding: isPhone ? "0 8px" : "0 20px",
          gap: isPhone ? 6 : 12,
        }}
      >
        {!isDesktop && (
          <button
            type="button"
            data-testid="nav-drawer-toggle"
            onClick={() => setNavOpen((open) => !open)}
            aria-label={navOpen ? t("femme.nav.closeMenu") : t("femme.nav.openMenu")}
            aria-expanded={navOpen}
            aria-controls="app-sidebar"
            style={{
              width: 44,
              height: 44,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "none",
              borderRadius: "var(--radius-pill)",
              background: "transparent",
              color: "var(--topbar-fg)",
              cursor: "pointer",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              {navOpen ? (
                <>
                  <line x1="6" y1="6" x2="18" y2="18" />
                  <line x1="18" y1="6" x2="6" y2="18" />
                </>
              ) : (
                <>
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </>
              )}
            </svg>
          </button>
        )}
        {/* Brand: Flowbit logo (accent = tenant skin) + the salon's name */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            minWidth: 0,
            flexShrink: isDesktop ? 0 : 1,
            width: isDesktop ? 220 : undefined,
          }}
        >
          <FlowbitLogo tone="dark" className="h-6 w-auto shrink-0" />
          {/* HU-66: on a phone, a PIN session shows who is signed in instead of the salon. */}
          <span
            data-testid="topbar-tenant-name"
            style={{
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--topbar-fg)",
              opacity: 0.85,
              display: isPhone ? "none" : undefined,
            }}
          >
            {me?.tenantName ?? t("femme.appName")}
          </span>
          {pinMode && isPhone && (
            <span
              data-testid="pin-session-name"
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontSize: 13,
                fontWeight: 700,
                color: "var(--topbar-fg)",
              }}
            >
              {displayName}
            </span>
          )}
        </div>


        {/* Right zone */}
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            gap: isPhone ? 6 : 14,
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          {/* Help tour button — before dark-mode toggle (HU-30 AC-6) */}
          {guidedTourEnabled && !pinMode && tourKey && (
            <button
              data-tour="topbar-help-tour"
              type="button"
              onClick={startTour}
              title={t("femme.tour.helpButton.aria")}
              aria-label={t("femme.tour.helpButton.aria")}
              style={{
                width: isPhone ? 44 : 32,
                height: isPhone ? 44 : 32,
                borderRadius: "var(--radius-pill)",
                border: "1px solid transparent",
                background: !hasSeenTour(tourKey) ? "var(--topbar-fg)" : "var(--topbar-ctl)",
                color: !hasSeenTour(tourKey) ? "var(--topbar-sel-fg)" : "var(--topbar-fg)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
                fontWeight: 700,
                flexShrink: 0,
                transition: "background 0.15s",
                fontFamily: "var(--font-heading)",
                // seenVersion keeps the derived color reactive
                outline: seenVersion >= 0 ? undefined : undefined,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "var(--topbar-ctl-hover)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = !hasSeenTour(tourKey)
                  ? "var(--topbar-fg)"
                  : "var(--topbar-ctl)";
              }}
            >
              ?
            </button>
          )}
          {!isPhone && themeToggleFor(true)}
          {/* Language switcher */}
          {!isPhone && languageSwitchFor(true)}

          {/* Notifications (no panel behind it yet — dropped on phones to make room) */}
          {!isPhone && (
          <button
            data-tour="topbar-notifications"
            type="button"
            aria-label={t("femme.topbar.notifications")}
            style={{
              width: 32,
              height: 32,
              borderRadius: "var(--radius-pill)",
              background: "var(--topbar-ctl)",
              color: "var(--topbar-fg)",
              border: "1px solid transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              position: "relative",
              flexShrink: 0,
            }}
          >
            <BellIcon />
          </button>
          )}

          {/* Conversational assistant (ASSISTANT_CHATBOT flag; never in a shared-device PIN session) */}
          <AssistantButton isPhone={isPhone} />

          {/* User profile */}
          {pinMode ? (
            <div data-testid="pin-session-bar" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              {!isPhone && (
                <span
                  data-testid="pin-session-name"
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: "var(--topbar-fg)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    maxWidth: 220,
                  }}
                >
                  {displayName}
                </span>
              )}
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 sm:h-11 sm:min-h-11"
                data-testid="switch-professional"
                onClick={() => logout()}
              >
                {t("femme.sharedDevice.switchProfessional")}
              </Button>
            </div>
          ) : (
          <div data-tour="topbar-user-menu" ref={userMenuRef} style={{ position: "relative" }}>
            {/* ── Trigger ── */}
            <div
              role="button"
              tabIndex={0}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              aria-label={t("femme.topbar.userMenuTriggerAria")}
              onClick={() => setUserMenuOpen((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setUserMenuOpen((prev) => !prev);
                }
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "4px 8px",
                minHeight: 44,
                borderRadius: "var(--radius-pill)",
                cursor: "pointer",
                background: userMenuOpen ? "var(--topbar-ctl)" : "transparent",
                transition: "background 0.15s",
              }}
              onMouseEnter={(e) => {
                if (!userMenuOpen) e.currentTarget.style.background = "var(--topbar-ctl)";
              }}
              onMouseLeave={(e) => {
                if (!userMenuOpen) e.currentTarget.style.background = "transparent";
              }}
            >
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "var(--radius-pill)",
                  background: "rgb(var(--fb-accent))",
                  color: "rgb(var(--fb-accent-ink))",
                  fontSize: 10,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {initials}
              </div>
              {!isPhone && (
              <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "var(--topbar-fg)" }}>
                  {displayName}
                </span>
                <span style={{ fontSize: 10, color: "var(--topbar-fg)", opacity: 0.75 }}>
                  {isProfessional ? t("femme.nav.professionalRole") : t("femme.nav.adminRole")}
                </span>
              </div>
              )}
              <svg
                width="10"
                height="6"
                viewBox="0 0 10 6"
                fill="none"
                aria-hidden
                style={{
                  marginLeft: 2,
                  flexShrink: 0,
                  transition: "transform 0.15s",
                  transform: userMenuOpen ? "rotate(180deg)" : "rotate(0deg)",
                }}
              >
                <path
                  d="M1 1L5 5L9 1"
                  stroke="var(--topbar-fg)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* ── Menú desplegable ── */}
            {userMenuOpen && (
              <div
                role="menu"
                style={{
                  position: "absolute",
                  top: "calc(100% + 6px)",
                  right: 0,
                  minWidth: 200,
                  background: "var(--color-white)",
                  border: "var(--border-default)",
                  borderRadius: "var(--radius-lg)",
                  boxShadow: "0 4px 20px rgba(0,0,0,0.08)",
                  overflow: "hidden",
                  zIndex: 200,
                }}
              >
                <div
                  style={{
                    padding: "10px 14px",
                    borderBottom: "var(--border-default)",
                    background: "var(--color-stone)",
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 500,
                      color: "var(--color-ink)",
                    }}
                  >
                    {displayName}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--color-ink-3)",
                      marginTop: 2,
                    }}
                  >
                    {email}
                  </div>
                </div>

                <MenuItem
                  onClick={() => {
                    setUserMenuOpen(false);
                    setProfileModalTab("profile");
                    setProfileModalOpen(true);
                  }}
                  color="var(--color-ink)"
                  hoverBg="var(--color-stone)"
                  icon={
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                      <circle cx="7" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.2" />
                      <path
                        d="M2 12c0-2.2 2.2-4 5-4s5 1.8 5 4"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  }
                  label={t("femme.topbar.userMenuUserSettings")}
                />

                {/* Issue #310: the impersonation session's user is the Platform Admin — their own
                    password is never changed from inside a tenant. */}
                {!isImpersonation && (
                <MenuItem
                  onClick={() => {
                    setUserMenuOpen(false);
                    setProfileModalTab("password");
                    setProfileModalOpen(true);
                  }}
                  color="var(--color-ink)"
                  hoverBg="var(--color-stone)"
                  icon={
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                      <rect x="2" y="6" width="10" height="7" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
                      <path d="M4.5 6V4.5a2.5 2.5 0 0 1 5 0V6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                    </svg>
                  }
                  label={t("femme.topbar.userMenuChangePassword")}
                />
                )}

                <div
                  style={{
                    height: "0.5px",
                    background: "var(--color-stone-md)",
                    margin: "0 14px",
                  }}
                />

                <MenuItem
                  onClick={() => {
                    setUserMenuOpen(false);
                    logout();
                  }}
                  color="var(--color-danger)"
                  hoverBg="var(--color-danger-lt)"
                  icon={
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
                      <path
                        d="M5 2H2.5A.5.5 0 002 2.5v9a.5.5 0 00.5.5H5"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M9 4.5L12 7l-3 2.5M12 7H5.5"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  }
                  label={t("femme.nav.logout")}
                />
              </div>
            )}
          </div>
          )}
        </div>
      </header>

      {/* ── SIDEBAR (drawer below 1024px) ── */}
      {!isDesktop && navOpen && (
        <div
          data-testid="nav-drawer-backdrop"
          aria-hidden
          onClick={() => setNavOpen(false)}
          style={{
            position: "fixed",
            inset: `${TOPBAR_HEIGHT}px 0 0 0`,
            background: "rgba(0, 0, 0, 0.35)",
            zIndex: 90,
          }}
        />
      )}
      <DrawerNavContext.Provider value={!isDesktop}>
      <aside
        id="app-sidebar"
        data-tour="nav-sidebar"
        data-testid="app-sidebar"
        style={{
          position: "fixed",
          top: TOPBAR_HEIGHT,
          left: 0,
          bottom: 0,
          width: isDesktop ? 220 : "min(280px, 85vw)",
          zIndex: isDesktop ? undefined : 95,
          boxShadow: isDesktop ? undefined : "4px 0 24px rgba(0, 0, 0, 0.15)",
          background: "var(--color-white)",
          borderRight: "var(--border-default)",
          padding: "16px 10px",
          paddingBottom: "max(16px, env(safe-area-inset-bottom))",
          display: !isDesktop && !navOpen ? "none" : "flex",
          flexDirection: "column",
          gap: 2,
          overflowY: "auto",
        }}
        aria-label={t("femme.nav.mainLabel")}
        onClick={(e) => {
          // Tapping a link closes the drawer — also the current page's, whose path doesn't change.
          if (!isDesktop && (e.target as HTMLElement).closest("a")) setNavOpen(false);
        }}
      >
        <SectionLabel label={t("femme.nav.sectionMain")} />
        {/* Admin: «Resumen» (how the salon is doing) and «Hoy» (the working-day screen). Professionals
            have a single home, their working-day screen. */}
        <SideNavItem
          to="/app"
          end
          label={isProfessional ? t("femme.nav.today") : t("femme.nav.dashboard")}
          icon={<DashboardIcon />}
          tourId="nav-dashboard"
        />
        {!isProfessional && (
          <SideNavItem
            to="/app/hoy"
            label={t("femme.nav.today")}
            icon={<TodayIcon />}
            tourId="nav-today"
            badge={requestCount}
          />
        )}
        <SideNavItem to="/app/calendar" label={t("femme.nav.calendar")} icon={<CalendarIcon />} tourId="nav-calendar" />
        {!isProfessional && (
          <SideNavItem
            to="/app/dashboards"
            label={t("femme.nav.dashboards")}
            icon={<DashboardsIcon />}
            tourId="nav-dashboards"
          />
        )}

        {/* HU-65: Stock is admin-only for now (issue #38 follow-up) — professionals don't see it. */}
        {stockEnabled && !isProfessional && (
          <StockNavButton
            theme={theme === "dark" ? "dark" : "light"}
            lang={i18n.resolvedLanguage?.startsWith("es") ? "es" : "en"}
          />
        )}

        {!isProfessional && (
          <>
            <SectionLabel label={t("femme.nav.sectionManagement")} />
            <SideNavItem to="/app/catalog" label={t("femme.nav.catalog")} icon={<ServicesIcon />} tourId="nav-catalog" />
            <SideNavItem to="/app/clients" label={t("femme.nav.clients")} icon={<ClientsIcon />} tourId="nav-clients" />
            <SideNavItem
              to="/app/service-records"
              label={t("femme.nav.serviceRecords")}
              icon={<ServiceRecordIcon />}
              tourId="nav-service-records"
            />

            <SectionLabel label={t("femme.nav.sectionFinance")} />
            <SideNavItem to="/app/billing" label={t("femme.nav.billing")} icon={<BillingIcon />} tourId="nav-billing" />
            <SideNavItem
              to="/app/propinas"
              label={t("femme.nav.propinas")}
              icon={<PropinasIcon />}
              tourId="nav-propinas"
            />
            {commissionsEnabled && (
              <SideNavItem
                to="/app/commissions"
                label={t("femme.nav.commissions")}
                icon={<CommissionsIcon />}
                tourId="nav-commissions"
              />
            )}
          </>
        )}

        {/* HU-68 AC9: restricted client list (names → technical sheet); not in PIN sessions. */}
        {isProfessional && !pinMode && (
          <SideNavItem to="/app/clients" label={t("femme.nav.clients")} icon={<ClientsIcon />} tourId="nav-clients" />
        )}

        {/* HU-COM-07: the professional's own (read-only) commissions. */}
        {isProfessional && commissionsEnabled && !pinMode && (
          <SideNavItem
            to="/app/my-commissions"
            label={t("femme.nav.myCommissions")}
            icon={<CommissionsIcon />}
            tourId="nav-my-commissions"
          />
        )}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {isPhone && (
          <div
            data-testid="drawer-preferences"
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px" }}
          >
            {themeToggleFor(false)}
            {languageSwitchFor(false)}
          </div>
        )}

        {!isProfessional && (
          <SideNavItem
            to="/app/settings"
            label={t("femme.nav.businessSettings")}
            icon={<SettingsIcon />}
            tourId="nav-settings"
          />
        )}

        {/* User block */}
        <button
          type="button"
          onClick={() => logout()}
          aria-label={t("femme.nav.logout")}
          style={{
            paddingTop: 10,
            minHeight: 44,
            borderTop: "var(--border-default)",
            borderLeft: "none",
            borderRight: "none",
            borderBottom: "none",
            display: "flex",
            alignItems: "center",
            gap: 8,
            cursor: "pointer",
            background: "transparent",
            textAlign: "left",
            width: "100%",
          }}
        >
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: "var(--radius-pill)",
              background: "var(--color-rose-md)",
              color: "var(--color-rose-dk)",
              fontSize: 10,
              fontWeight: 500,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {initials}
          </div>
          <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
            <span style={{ fontSize: 11, fontWeight: 500, color: "var(--color-ink)" }}>
              {displayName}
            </span>
            <span style={{ fontSize: 10, color: "var(--color-ink-3)" }}>
              {pinMode ? t("femme.sharedDevice.switchProfessional") : t("femme.nav.logout")}
            </span>
          </div>
        </button>
      </aside>
      </DrawerNavContext.Provider>

      {/* ── MAIN ── */}
      <main
        style={{
          marginLeft: isDesktop ? 220 : 0,
          marginRight: assistantDocked ? ASSISTANT_PANEL_WIDTH : 0,
          transition: "margin-right 150ms ease",
          marginTop: TOPBAR_HEIGHT,
          padding: isPhone ? "12px 12px calc(80px + env(safe-area-inset-bottom))" : isDesktop ? 24 : 16,
          minWidth: 0,
          minHeight: `calc(100vh - ${TOPBAR_HEIGHT}px)`,
          background: "var(--color-stone)",
        }}
      >
        {isImpersonation && me && (
          <Alert
            role="status"
            variant="warning"
            data-testid="impersonation-banner"
            title={t("femme.impersonation.bannerTitle")}
            className="mb-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0">
                {t("femme.impersonation.bannerBody", {
                  tenant: me.tenantName ?? "",
                  email: me.email,
                })}
              </span>
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                onClick={endImpersonation}
              >
                {t("femme.impersonation.end")}
              </Button>
            </div>
          </Alert>
        )}
        <Outlet />
      </main>

      {/* HU-FTE-01 criterio 8: the warning before charging a ficha with a missing technical record. */}
      {!isProfessional && <TechnicalChargeGateHost />}

      <AssistantPanel />

      {isPhone && !navOpen && (
        <nav
          data-testid="bottom-nav"
          aria-label={t("femme.nav.bottomLabel")}
          className="fixed inset-x-0 bottom-0 z-[80] grid grid-cols-3 gap-1 border-t border-line bg-surface px-2 pt-1"
          style={{ paddingBottom: "max(8px, env(safe-area-inset-bottom))" }}
        >
          <BottomNavLink to="/app" end label={t("femme.nav.bottomHome")} icon={<DashboardIcon />} />
          <BottomNavLink to="/app/calendar" label={t("femme.nav.bottomCalendar")} icon={<CalendarIcon />} />
          <button
            type="button"
            data-testid="bottom-nav-more"
            onClick={() => setNavOpen(true)}
            aria-controls="app-sidebar"
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-ink-3"
          >
            <span aria-hidden="true" className="flex h-5 items-center text-xl leading-none">☰</span>
            {t("femme.nav.bottomMore")}
          </button>
        </nav>
      )}

      {profileModalOpen && me && (
        <UserProfileModal
          me={me}
          initialTab={profileModalTab}
          onClose={() => setProfileModalOpen(false)}
        />
      )}
      <TourJoyride enabled={guidedTourEnabled && !pinMode} />
    </div>
  );
}
