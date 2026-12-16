import type { FemmeTourStepDef } from "../useTour";

export const timeOffSettingsSteps: FemmeTourStepDef[] = [
  {
    target: "[data-tour='time-off-absences']",
    titleKey: "femme.tour.timeOffSettings.absences.title",
    contentKey: "femme.tour.timeOffSettings.absences.content",
    placement: "bottom",
  },
  {
    target: "[data-tour='time-off-closures']",
    titleKey: "femme.tour.timeOffSettings.closures.title",
    contentKey: "femme.tour.timeOffSettings.closures.content",
    placement: "top",
  },
];
