// What each note type adds to the note page (components/scribe/ScribePage):
// its own fields and sections, its note card's title and tools (billing
// codes, Don't miss, Hearth, What's Missing?), where its recordings go,
// and anything else that differs from the website's other tabs. The page
// itself is the same for all eight; how each note is written is in
// lib/scribe/write.ts (writeFor), so a write kept for a connection is written
// the same way with no page open.
import type { ReactNode } from "react";

import type { Target } from "@/lib/recordings";
import type { Draft } from "@/lib/scribe/drafts";
import type { NoteTools } from "../NoteCard";
import { chartSection } from "./chart";
import { edSection } from "./ed";
import { hospitalSection } from "./hospital";
import { sickSection } from "./sick";
import { soapSection } from "./soap";
import { wellSection } from "./well";

export type Edit = (patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void;
export type SectionCtx = {
  draft: Draft; edit: Edit; toast: (m: string, o?: { error?: boolean }) => void;
  /** Records into this note, at a target (a Hospital Course document, SSHADESS, an ED stage). */
  record: (target: Target) => Promise<boolean>;
  busy?: string; model: string;
  /** The page's Refine sheet (ED's Refine latest). */
  openRefine: () => void;
  /** The page's own capture (its action bar's Listen In). */
  capture: () => void;
};
export type BarCtx = {
  manualSave: () => void; recordingPending: boolean;
  draft: Draft; busy?: string; online: boolean; write: () => void; copy: () => void; copied: boolean; refine: () => void;
  toast: (m: string, o?: { error?: boolean }) => void; capture: () => void; model: string;
};

export type TypeSection = {
  /** The header's line before the save state ("ED Encounter · Stage 2"); the type's name by default. */
  subtitle?: (d: Draft) => string;
  noteTitle?: (d: Draft) => string;
  hideAge?: boolean;
  agePlaceholder?: string;
  /** Hospital Course and Chart Review: written from documents, no transcript card. */
  noTranscript?: boolean;
  transcriptTitle?: string;
  /** Where the page's own capture records into ("stage:2" for ED); the transcript by default. */
  target?: (d: Draft) => Target;
  /** Whether the page has turned over to the note (ED: only once Save & Done has made the final note). */
  flipped?: (d: Draft) => boolean;
  /** Above everything (Well Visit's subtabs). */
  top?: (ctx: SectionCtx) => ReactNode;
  /** More of PATIENT INFO, before the Model row. */
  patientFields?: (ctx: SectionCtx) => ReactNode;
  /** The type's own sections, under the transcript. */
  body?: (ctx: SectionCtx) => ReactNode;
  /** Supporting material below the note (ED's MDM, Hospital Course's What's missing). */
  afterNote?: (ctx: SectionCtx) => ReactNode;
  /** Read-only history instead of the usual editable fields on a completed note. */
  review?: (ctx: SectionCtx) => ReactNode;
  tools?: (d: Draft) => NoteTools;
  /** Hospital Course's What's Missing?. */
  whatsMissing?: boolean;
  /** What Copy note copies, when it isn't the note as it stands. */
  copyText?: (d: Draft) => string;
  noteEditable?: (d: Draft) => boolean;
  refineTitle?: string;
  /** The type's own action bar when it has one for this state (ED's Add more / Save & Done); null for the page's. */
  actionBar?: (ctx: BarCtx) => ReactNode | null;
};

const hpiTools = (d: Draft, nextcloudType: string): NoteTools => ({
  billing: { noteType: "hpi", patientAge: d.patient.age, visitType: d.patient.setting },
  dontMiss: { noteType: "hpi", patientAge: d.patient.age, chiefComplaint: d.patient.cc },
  nextcloudType,
});

export function typeSection(d: Draft): TypeSection {
  switch (d.type) {
    case "encounter":
      return { tools: (x) => hpiTools(x, "hpi-encounter") };
    case "dictation":
      return {
        tools: (x) => ((x.variant || "hpi") === "hpi"
          ? hpiTools(x, "hpi-dictation")
          : { billing: { noteType: "soap", patientAge: x.patient.age }, nextcloudType: "hpi-dictation" }),
      };
    case "soap": return soapSection;
    case "sickvisit": return sickSection;
    case "wellvisit": return wellSection;
    case "ed": return edSection(d);
    case "hospital": return hospitalSection;
    case "chart": return chartSection;
    default: return {};
  }
}
