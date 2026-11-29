// The web's Bedside, shipped with the app: its sixteen areas, the page that
// draws them (src/shared/bedside-page.js, packed from the web's own markup and
// scripts by scripts/sync-shared.js) and the pictures that page opens.
import type { ImageSourcePropType } from "react-native";

import type { IconName } from "@/components/Icon";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PAGE: string = require("../shared/bedside-page.js");

// The web's pills, in the web's order and words.
export const AREAS: { key: string; title: string; icon: IconName }[] = [
  { key: "neonatal", title: "Neonatal", icon: "baby" },
  { key: "airway", title: "Airway/RSI", icon: "wind" },
  { key: "cardiac", title: "Cardiac Arrest", icon: "heartPulse" },
  { key: "respiratory", title: "Respiratory", icon: "lungs" },
  { key: "ventilation", title: "O2 & Ventilation", icon: "fan" },
  { key: "seizure", title: "Seizures", icon: "brain" },
  { key: "sepsis", title: "Sepsis & Fever", icon: "virus" },
  { key: "anaphylaxis", title: "Anaphylaxis", icon: "syringe" },
  { key: "sedation", title: "Sedation", icon: "bed" },
  { key: "agitation", title: "Agitation", icon: "user" },
  { key: "antiemetics", title: "Antiemetics", icon: "pill" },
  { key: "antimicrobials", title: "Antimicrobials", icon: "bug" },
  { key: "burns", title: "Burns", icon: "flame" },
  { key: "toxicology", title: "Toxicology", icon: "flask" },
  { key: "trauma", title: "Trauma", icon: "bandage" },
  { key: "sutures", title: "Sutures", icon: "scissors" },
];

// Every picture the page links to (test/mobile-shared-data.test.js checks
// none is missing).
export const PICTURES: Record<string, ImageSourcePropType> = {
  "/img/nrp_pathway.png": require("../../assets/bedside/nrp_pathway.jpg"),
  "/img/epilepsy_eiic_pathway.png": require("../../assets/bedside/epilepsy_eiic_pathway.png"),
};

// What the page says back: ready, a picture to open, or a script error.
export type BedsideMessage =
  | { type: "ready"; section: string }
  | { type: "image"; src: string; title: string }
  | { type: "error"; message: string };

// The page opened on one area, with the weight filled in where it fits.
export function bedsidePage(section: string, weightKg: number | null): string {
  const opts = JSON.stringify({ section, weight: weightKg && weightKg > 0 ? weightKg : null });
  return PAGE.replace("/*__PA__*/", "window.__PA = " + opts.replace(/</g, "\\u003c") + ";");
}

// The weight typed on the Bedside screen, kept while the app is open so every
// area opens with it; never written to the phone.
let weight = "";
export const bedsideWeight = {
  get: () => weight,
  set: (v: string) => { weight = v; },
};
