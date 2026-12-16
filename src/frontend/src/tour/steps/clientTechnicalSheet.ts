import type { FemmeTourStepDef } from "../useTour";

export const clientTechnicalSheetSteps: FemmeTourStepDef[] = [
  {
    target: "[data-tour='technical-sheet-header']",
    titleKey: "femme.tour.clientTechnicalSheet.header.title",
    contentKey: "femme.tour.clientTechnicalSheet.header.content",
    placement: "bottom",
  },
  {
    target: "[data-tour='technical-sheet-form']",
    titleKey: "femme.tour.clientTechnicalSheet.form.title",
    contentKey: "femme.tour.clientTechnicalSheet.form.content",
    placement: "top",
  },
  {
    target: "[data-tour='technical-sheet-health']",
    titleKey: "femme.tour.clientTechnicalSheet.health.title",
    contentKey: "femme.tour.clientTechnicalSheet.health.content",
    placement: "top",
  },
  {
    target: "[data-tour='technical-sheet-history']",
    titleKey: "femme.tour.clientTechnicalSheet.history.title",
    contentKey: "femme.tour.clientTechnicalSheet.history.content",
    placement: "top",
  },
];
