import type { BookingCatalog } from "../api/bookingSettings";

type CatalogService = BookingCatalog["services"][number];

/** The services of one category, in the order the server lists them. A service with no category goes in the «» group (slug «none»). */
export type ServiceGroup = { key: string; name: string | null; services: CatalogService[] };

/** Lower-case text without accents, to compare category names the way a person reads them. */
function plain(v: string): string {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** «Tratamientos» is the catch-all of the salon (hundreds of products and rituals): it always goes last. */
const LAST_CATEGORY = "tratamientos";

/**
 * Groups by `categoryName` and puts the groups in a fixed, predictable order: the categories alphabetically
 * (accents and case ignored), then the services with no category, and «Tratamientos» always at the very end.
 */
export function groupByCategory(services: CatalogService[]): ServiceGroup[] {
  const groups = new Map<string, ServiceGroup>();
  for (const s of services) {
    const name = s.categoryName?.trim() ? s.categoryName.trim() : null;
    const key = name ?? "";
    const group = groups.get(key);
    if (group) group.services.push(s);
    else groups.set(key, { key, name, services: [s] });
  }
  const rank = (g: ServiceGroup) => (g.name === null ? 1 : plain(g.name) === LAST_CATEGORY ? 2 : 0);
  return [...groups.values()].sort((a, b) => {
    const r = rank(a) - rank(b);
    return r !== 0 ? r : plain(a.name ?? "").localeCompare(plain(b.name ?? ""), "es");
  });
}

/** Whether this is the «Tratamientos» group, the one that is always shown last. */
export function isLastGroup(g: Pick<ServiceGroup, "name">): boolean {
  return g.name !== null && plain(g.name) === LAST_CATEGORY;
}

/** Stable id of a group for test ids and DOM ids («» → «none»). */
export function groupSlug(g: Pick<ServiceGroup, "key">): string {
  return g.key || "none";
}

/** Case- and accent-insensitive «contains», so «tintura» finds «Tintura de raíz» and «manicura» finds «Manicúra». */
export function matchesText(text: string, query: string): boolean {
  const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return norm(text).includes(norm(query.trim()));
}
