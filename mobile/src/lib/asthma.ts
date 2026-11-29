// The asthma assessment's rules: the website's own module
// (public/js/calculators/asthma.js), copied unchanged into src/shared by
// scripts/sync-shared.js, so the phone says exactly what the website says.
// Only the typing lives here, and the summary as a PDF page.
/* eslint-disable @typescript-eslint/no-require-imports */
const RULES = require("../shared/calculators/asthma.js");
/* eslint-enable @typescript-eslint/no-require-imports */

export type BandId = "u5" | "6-11" | "12+";
export type RelieverId = "ics-formoterol" | "ics-saba" | "saba";
export type Step = "none" | number;
export type Tone = "good" | "warn" | "bad" | "critical" | "none";
export type Item = { id: string; text: string; note?: string; severe?: boolean; risk?: string };
export type Question = { id: "day" | "night" | "reliever" | "activity"; text: string; note?: string };
export type Plan = {
  step: number; label: string; title: string; source: string; note: string | null;
  options: { text: string; dose?: string; ics?: "low" | "medium"; preferred?: boolean }[];
};

export type AsthmaInput = {
  band: BandId | null;
  control: Partial<Record<Question["id"], boolean | null>>;
  risks: string[];
  reliever: RelieverId | null;
  step: Step | null;
  adherence: boolean | null;
  technique: boolean | null;
  comorbidities: string[];
  stable: boolean | null;
};

export type AsthmaResult = {
  band: BandId; reliever: RelieverId | null; track: 1 | 2 | null; step: Step | null;
  control: { level: "well" | "partly" | "uncontrolled" | null; yes: number; answered: number; total: number; label?: string; tone?: Tone };
  risk: { exacerbation: Item[]; airflow: Item[]; severe: boolean; tone: Tone; text: string };
  action: { id: string; label: string; tone: Tone; reasons: string[] } | null;
  current: Plan | null;
  plan: Plan | null;
  initialRows: { when: string; text?: string; t1?: string; t2?: string }[];
  icsDoses: { title: string; rows: [string, string, string][]; source: string } | null;
  checks: { items: string[]; source: string } | null;
  refer: { now: boolean; reasons: string[]; list: string[]; source: string };
  actionPlan: { items: string[]; source: string };
  notes: string[];
  disclaimer: string;
  source: string;
};

export type Finding = { id: string; label: string; note?: string; options: [string, string, "mild" | "moderate" | "severe" | "life-threatening"][] };
export type Exacerbation = {
  severity: "mild" | "moderate" | "severe" | "life-threatening" | null; label: string | null; tone: Tone | null;
  answered: number; total: number; drivers: string[]; steps: string[]; source: string; disclaimer: string;
};

export const asthma = RULES as {
  BANDS: { id: BandId; label: string; short: string }[];
  CONTROL_LEVELS: Record<"well" | "partly" | "uncontrolled", { id: string; label: string; tone: Tone }>;
  controlQuestions(band: BandId): Question[];
  relieverQuestionCounts(band: BandId, reliever: RelieverId | null): boolean;
  riskFactors(band: BandId): { exacerbation: Item[]; airflow: Item[] };
  comorbidities(band: BandId): Item[];
  relievers(band: BandId): { id: RelieverId; label: string }[];
  currentSteps(band: BandId, reliever: RelieverId | null): { id: Step; label: string }[];
  normalizeStep(band: BandId, reliever: RelieverId | null, step: Step | null): Step | null;
  assessAsthma(input: AsthmaInput): AsthmaResult | null;
  progress(input: AsthmaInput): { done: number; total: number };
  exacerbationFindings(band: BandId): Finding[];
  assessExacerbation(band: BandId, findings: Record<string, string>): Exacerbation | null;
  summarySections(result: AsthmaResult | null, exacerbation: Exacerbation | null, date?: Date): Summary | null;
  acuteSummarySections(band: BandId, exacerbation: Exacerbation | null, date?: Date): Summary | null;
  sectionsText(summary: Summary | null): string;
};

/** The clinical summary, built by the rules from the boxes ticked (summarySections in the shared module). */
export type Summary = { title: string; date: string | null; sections: { title: string; lines: { text: string; item?: boolean }[] }[]; footer: string[] };

export function emptyInput(band: BandId | null = null): AsthmaInput {
  return { band, control: {}, risks: [], reliever: null, step: null, adherence: null, technique: null, comorbidities: [], stable: null };
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** The summary as a printable page: the title, the date, each section with its list, the footer. */
export function summaryAsHtml(summary: Summary): string {
  let body = `<h1>${escape(summary.title)}</h1>` + (summary.date ? `<p class="d">${escape(summary.date)}</p>` : "");
  for (const sec of summary.sections) {
    body += `<h2>${escape(sec.title)}</h2>`;
    let open = false;
    for (const l of sec.lines) {
      if (l.item && !open) { body += "<ul>"; open = true; }
      if (!l.item && open) { body += "</ul>"; open = false; }
      body += l.item ? `<li>${escape(l.text)}</li>` : `<p>${escape(l.text)}</p>`;
    }
    if (open) body += "</ul>";
  }
  body += `<div class="f">${summary.footer.map((f) => `<p>${escape(f)}</p>`).join("")}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>` +
    `body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111827;font-size:11.5pt;line-height:1.45;margin:32px}` +
    `h1{font-size:17pt;margin:0 0 2px}h2{font-size:10pt;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 4px;padding-bottom:2px;border-bottom:1px solid #ccc}` +
    `.d{color:#6b7280;font-size:10pt;margin:0 0 6px}p{margin:3px 0}ul{margin:2px 0 6px;padding-left:20px}li{margin:2px 0}` +
    `.f{margin-top:16px;padding-top:6px;border-top:1px solid #ccc;font-size:9.5pt;color:#444}` +
    `</style></head><body>${body}</body></html>`;
}
