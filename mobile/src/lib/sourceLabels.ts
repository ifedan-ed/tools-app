// How a source is described in the Sources sheet: at most two plain-word
// badges, and its meta line ("Page 3 · Pathway", "Not cited", and for admins
// its priority, boost and score) — the website's own
// public/js/assistant/sourceLabels.js, synced byte for byte into src/shared.
import type { Source } from "./types";

type Labelled = Source & { category?: string; visual_kind?: string; doc_type?: string; type?: string; source_priority?: string; source_boost?: number | string; score?: number | string };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Shared = require("../shared/sourceLabels.js") as {
  sourceLabel(value: unknown): string;
  sourceBadges(source: Labelled | null | undefined): string[];
  sourceMeta(source: Labelled | null | undefined, isAdmin: boolean): string[];
  isPubMedSource(source: Source | null | undefined): boolean;
  paperCitation(source: Source | null | undefined, withDoi?: boolean): string;
  paperUrl(source: Source | null | undefined): string;
  pagesText(source: Source | null | undefined): string;
};

export const sourceBadges = (source: Source | null | undefined): string[] => Shared.sourceBadges(source as Labelled);

/** A PubMed paper the assistant searched, not a library passage. */
export const isPubMedSource = (source: Source | null | undefined): boolean => Shared.isPubMedSource(source);

/** A paper's Vancouver reference without its PMID ("Smith JA, et al. Title. Journal. 2018;141(4):e1."); withDoi adds its DOI. */
export const paperCitation = (source: Source | null | undefined, withDoi = false): string => Shared.paperCitation(source, withDoi);

/** "page 6", "pages 1042, 1045", or "" when the source has no page. */
export const pagesText = (source: Source | null | undefined): string => Shared.pagesText(source);

/** The paper's PubMed page, or "" when it has no PMID. */
export const paperUrl = (source: Source | null | undefined): string => Shared.paperUrl(source);

/** The meta line, joined as the sheet shows it. */
export const sourceMeta = (source: Source | null | undefined, isAdmin: boolean): string => Shared.sourceMeta(source as Labelled, isAdmin).join(" · ");
