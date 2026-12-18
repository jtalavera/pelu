import type { BookingCatalog } from "../api/bookingSettings";

type CatalogService = BookingCatalog["services"][number];

/** The services of one category, in the order the server lists them. A service with no category goes in the «» group. */
export type ServiceGroup = { key: string; name: string | null; services: CatalogService[] };

/** Groups by `categoryName`, keeping the order in which each category first appears. */
export function groupByCategory(services: CatalogService[]): ServiceGroup[] {
  const groups = new Map<string, ServiceGroup>();
  for (const s of services) {
    const name = s.categoryName?.trim() ? s.categoryName.trim() : null;
    const key = name ?? "";
    const group = groups.get(key);
    if (group) group.services.push(s);
    else groups.set(key, { key, name, services: [s] });
  }
  return [...groups.values()];
}

/** Case- and accent-insensitive «contains», so «tintura» finds «Tintura de raíz» and «manicura» finds «Manicúra». */
export function matchesText(text: string, query: string): boolean {
  const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return norm(text).includes(norm(query.trim()));
}
