import type { ReactNode } from "react";
import { useMe } from "../../hooks/useMe";
import { useFeatureFlag } from "../../hooks/useFeatureFlags";

export type SettingsGroupId = "salon" | "billing" | "security";

export type SettingsSection = {
  id: string;
  group: SettingsGroupId;
  path: string;
  labelKey: string;
  descriptionKey: string;
  icon: ReactNode;
};

export const SETTINGS_GROUP_ORDER: SettingsGroupId[] = ["salon", "billing", "security"];

function SectionIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

const ICONS = {
  business: (
    <SectionIcon>
      <path d="M4 20V8l8-4 8 4v12" />
      <path d="M9 20v-5h6v5M9 10h.01M15 10h.01" />
    </SectionIcon>
  ),
  booking: (
    <SectionIcon>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4" />
    </SectionIcon>
  ),
  timeOff: (
    <SectionIcon>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M9.5 14.5l5 3.5M14.5 14.5l-5 3.5" />
    </SectionIcon>
  ),
  devices: (
    <SectionIcon>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </SectionIcon>
  ),
  stamp: (
    <SectionIcon>
      <path d="M8 14h8l1 4H7zM12 14v-3" />
      <circle cx="12" cy="7.5" r="3.5" />
      <path d="M5 21h14" />
    </SectionIcon>
  ),
  tax: (
    <SectionIcon>
      <path d="M6 18L18 6" />
      <circle cx="7.5" cy="7.5" r="2" />
      <circle cx="16.5" cy="16.5" r="2" />
    </SectionIcon>
  ),
  sifen: (
    <SectionIcon>
      <path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z" />
      <path d="M9 12l2.2 2.2L15.5 10" />
    </SectionIcon>
  ),
  notices: (
    <SectionIcon>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 7l8.5 6 8.5-6" />
    </SectionIcon>
  ),
  audit: (
    <SectionIcon>
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 11h6M9 15h6M9 7h3" />
    </SectionIcon>
  ),
};

/**
 * Sections of Configuración the signed-in person may open, in display order. Replaces the old tabs +
 * «⋯» menu: every entry is listed (grouped) in the settings navigation.
 */
export function useSettingsSections(): SettingsSection[] {
  return useSettingsSectionsState().sections;
}

/** Same list, plus whether the role is still being fetched (until then an admin looks like a non-admin). */
export function useSettingsSectionsState(): { sections: SettingsSection[]; loading: boolean } {
  const { me, loading } = useMe();
  const isTenantAdmin = me?.role === "ADMIN";
  const sifenEnabled = useFeatureFlag("SIFEN_ELECTRONIC_INVOICING");
  const bookingEnabled = useFeatureFlag("ONLINE_BOOKING");

  const all: (SettingsSection & { visible: boolean })[] = [
    {
      id: "business",
      group: "salon",
      path: "/app/settings/business",
      labelKey: "femme.settings.tabBusiness",
      descriptionKey: "femme.settings.descBusiness",
      icon: ICONS.business,
      visible: isTenantAdmin,
    },
    {
      id: "booking",
      group: "salon",
      path: "/app/settings/booking",
      labelKey: "femme.settings.tabBooking",
      descriptionKey: "femme.settings.descBooking",
      icon: ICONS.booking,
      visible: isTenantAdmin && bookingEnabled,
    },
    {
      id: "time-off",
      group: "salon",
      path: "/app/settings/time-off",
      labelKey: "femme.settings.tabTimeOff",
      descriptionKey: "femme.settings.descTimeOff",
      icon: ICONS.timeOff,
      visible: isTenantAdmin,
    },
    {
      id: "devices",
      group: "salon",
      path: "/app/settings/devices",
      labelKey: "femme.settings.tabSharedDevices",
      descriptionKey: "femme.settings.descDevices",
      icon: ICONS.devices,
      visible: isTenantAdmin,
    },
    {
      id: "notices",
      group: "salon",
      path: "/app/settings/notices",
      labelKey: "femme.settings.tabNotices",
      descriptionKey: "femme.settings.descNotices",
      icon: ICONS.notices,
      visible: isTenantAdmin,
    },
    {
      id: "fiscal-stamp",
      group: "billing",
      path: "/app/settings/fiscal-stamp",
      labelKey: "femme.settings.tabFiscalStamp",
      descriptionKey: "femme.settings.descFiscalStamp",
      icon: ICONS.stamp,
      visible: true,
    },
    {
      id: "taxes",
      group: "billing",
      path: "/app/settings/taxes",
      labelKey: "femme.settings.tabTaxes",
      descriptionKey: "femme.settings.descTaxes",
      icon: ICONS.tax,
      visible: true,
    },
    {
      id: "sifen",
      group: "billing",
      path: "/app/settings/sifen",
      labelKey: "femme.settings.tabSifen",
      descriptionKey: "femme.settings.descSifen",
      icon: ICONS.sifen,
      visible: isTenantAdmin && sifenEnabled,
    },
    {
      id: "audit",
      group: "security",
      path: "/app/settings/audit",
      labelKey: "femme.settings.tabAudit",
      descriptionKey: "femme.settings.descAudit",
      icon: ICONS.audit,
      visible: isTenantAdmin,
    },
  ];
  return { sections: all.filter((s) => s.visible), loading };
}
