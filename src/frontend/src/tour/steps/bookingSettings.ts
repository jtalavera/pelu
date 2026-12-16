import type { FemmeTourStepDef } from "../useTour";

export const bookingSettingsSteps: FemmeTourStepDef[] = [
  {
    target: "[data-tour='booking-accepting']",
    titleKey: "femme.tour.bookingSettings.accepting.title",
    contentKey: "femme.tour.bookingSettings.accepting.content",
    placement: "bottom",
  },
  {
    target: "[data-tour='booking-link']",
    titleKey: "femme.tour.bookingSettings.link.title",
    contentKey: "femme.tour.bookingSettings.link.content",
    placement: "bottom",
  },
  {
    target: "[data-tour='booking-tab-catalog']",
    titleKey: "femme.tour.bookingSettings.catalog.title",
    contentKey: "femme.tour.bookingSettings.catalog.content",
    placement: "bottom",
  },
  {
    target: "[data-tour='booking-tab-rules']",
    titleKey: "femme.tour.bookingSettings.rules.title",
    contentKey: "femme.tour.bookingSettings.rules.content",
    placement: "bottom",
  },
];
