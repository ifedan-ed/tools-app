// Review of systems and physical examination, as the website's note pages
// have them (public/js/sickVisit.js and shadess.js): the fifteen ROS and
// seventeen PE systems, the chief-complaint rules that pick which to show,
// and the text a note request carries for them. Each system is WNL / Normal,
// Abnormal (with what was found) or Not reviewed / Not examined.
export type System = { key: string; label: string; detail: string };
export type Status = "" | "wnl" | "abnormal" | "notrev";
/** `${key}_status` and `${key}_note`, as the website keeps them. */
export type SystemsData = Record<string, string>;

export const ROS_SYSTEMS: System[] = [
  { key: "constitutional", label: "Constitutional", detail: "fever, fatigue, weight loss/gain, appetite" },
  { key: "eyes", label: "Eyes", detail: "vision changes, discharge, redness" },
  { key: "ent", label: "ENT", detail: "ear pain, congestion, sore throat, mouth sores" },
  { key: "cardiovascular", label: "Cardiovascular", detail: "chest pain, palpitations, murmur" },
  { key: "respiratory", label: "Respiratory", detail: "cough, wheeze, dyspnea" },
  { key: "gastrointestinal", label: "Gastrointestinal", detail: "nausea, vomiting, diarrhea, constipation, abdominal pain" },
  { key: "genitourinary", label: "Genitourinary", detail: "dysuria, frequency, discharge, menstrual" },
  { key: "musculoskeletal", label: "Musculoskeletal", detail: "joint pain, swelling, gait issues, back pain" },
  { key: "skin", label: "Skin", detail: "rash, lesions, itch, hair/nail changes" },
  { key: "neurological", label: "Neurological", detail: "headache, dizziness, seizures, numbness" },
  { key: "psychiatric", label: "Psychiatric", detail: "mood, anxiety, sleep, behavior changes" },
  { key: "endocrine", label: "Endocrine", detail: "polyuria/polydipsia, heat/cold intolerance, growth concerns" },
  { key: "hematologic", label: "Hematologic/Lymphatic", detail: "bruising, bleeding, lymph nodes" },
  { key: "allergic", label: "Allergic/Immunologic", detail: "allergic reactions, frequent infections" },
  { key: "developmental", label: "Developmental/Behavioral", detail: "milestones, school, social" },
];

export const PE_SYSTEMS: System[] = [
  { key: "general", label: "General Appearance", detail: "WDWN, alert, NAD, etc." },
  { key: "peEyes", label: "Eyes", detail: "PERRL, conjunctiva, EOM" },
  { key: "ears", label: "Ears", detail: "TMs, canals, hearing" },
  { key: "nose", label: "Nose", detail: "mucosa, septum, turbinates" },
  { key: "mouthThroat", label: "Mouth/Throat", detail: "lips, gums, teeth, tonsils, pharynx" },
  { key: "neck", label: "Neck", detail: "lymph nodes, thyroid, masses" },
  { key: "chestLungs", label: "Chest/Lungs", detail: "air entry, wheezing, retractions" },
  { key: "peCv", label: "Cardiovascular", detail: "S1/S2, murmur, pulses, cap refill" },
  { key: "abdomen", label: "Abdomen", detail: "soft, tenderness, organomegaly, BS" },
  { key: "guTanner", label: "Genitourinary/Tanner", detail: "Tanner stage, genitalia, hernias" },
  { key: "msk", label: "Musculoskeletal", detail: "strength, ROM, gait, spine" },
  { key: "extremities", label: "Extremities", detail: "tone, reflexes, clubbing, edema" },
  { key: "peSkin", label: "Skin", detail: "rashes, lesions, cafe au lait, bruises" },
  { key: "peNeuro", label: "Neurological", detail: "CN intact, DTRs, coordination" },
  { key: "lymphatic", label: "Lymphatic", detail: "cervical, axillary, inguinal nodes" },
  { key: "breast", label: "Breast", detail: "if indicated by age/Tanner" },
  { key: "pePsych", label: "Psychiatric", detail: "affect, mood, behavior during exam" },
];

/** The words on each status button: ROS and PE say "normal" differently. */
export const ROS_LABELS = { wnl: "WNL", abnormal: "Abnormal", notrev: "Not reviewed" } as const;
export const PE_LABELS = { wnl: "Normal", abnormal: "Abnormal", notrev: "Not examined" } as const;

// Chief-complaint keyword → the ROS and PE systems worth showing.
const INFERENCE_RULES: { keywords: string[]; ros: string[]; pe: string[] }[] = [
  { keywords: ["ear", "hearing", "otalgia", "otitis"], ros: ["constitutional", "ent"], pe: ["general", "ears", "nose", "mouthThroat", "neck"] },
  { keywords: ["throat", "strep", "pharyn", "tonsil"], ros: ["constitutional", "ent"], pe: ["general", "mouthThroat", "neck", "ears", "lymphatic"] },
  { keywords: ["cough", "breath", "asthma", "wheez", "respiratory", "bronch"], ros: ["constitutional", "respiratory", "cardiovascular", "ent"], pe: ["general", "chestLungs", "peCv", "ears", "nose"] },
  { keywords: ["stomach", "vomit", "nausea", "diarr", "abdomin", "constip", "belly"], ros: ["constitutional", "gastrointestinal", "genitourinary"], pe: ["general", "abdomen", "chestLungs", "peCv", "peSkin"] },
  { keywords: ["fever", "temp", "hot"], ros: ["constitutional", "ent", "respiratory", "gastrointestinal"], pe: ["general", "ears", "mouthThroat", "chestLungs", "abdomen", "peSkin", "lymphatic"] },
  { keywords: ["rash", "skin", "itch", "eczema", "hives", "dermat"], ros: ["constitutional", "skin", "allergic"], pe: ["general", "peSkin", "chestLungs", "peCv", "lymphatic"] },
  { keywords: ["headache", "head", "migrain"], ros: ["constitutional", "neurological", "eyes", "ent"], pe: ["general", "peNeuro", "peEyes", "ears", "neck"] },
  { keywords: ["urin", "uti", "dysuria", "bladder", "kidney"], ros: ["constitutional", "genitourinary", "gastrointestinal"], pe: ["general", "abdomen", "guTanner", "chestLungs", "peCv"] },
  { keywords: ["joint", "knee", "limb", "leg", "arm", "ankle", "musculo", "back", "pain"], ros: ["constitutional", "musculoskeletal", "neurological"], pe: ["general", "msk", "extremities", "peNeuro", "peSkin"] },
  { keywords: ["anxi", "mood", "behav", "depress", "mental", "school"], ros: ["constitutional", "psychiatric", "neurological", "developmental"], pe: ["general", "pePsych", "peNeuro", "peSkin"] },
];

export const DEFAULT_ROS = ["constitutional", "ent", "respiratory", "gastrointestinal"];
export const DEFAULT_PE = ["general", "ears", "chestLungs", "peCv", "abdomen", "peSkin", "peNeuro"];

const byKey = (list: System[], keys: string[]) => keys.map((k) => list.find((s) => s.key === k)).filter(Boolean) as System[];

export const defaultRos = () => byKey(ROS_SYSTEMS, DEFAULT_ROS);
export const defaultPe = () => byKey(PE_SYSTEMS, DEFAULT_PE);

/** The four ROS and seven PE systems a chief complaint calls for. */
export function inferSystems(cc: string): { ros: System[]; pe: System[] } {
  const lc = (cc || "").toLowerCase();
  const rosSet = new Set<string>();
  const peSet = new Set<string>();
  let matched = false;
  for (const rule of INFERENCE_RULES) {
    if (rule.keywords.some((kw) => lc.includes(kw))) {
      matched = true;
      rule.ros.forEach((k) => rosSet.add(k));
      rule.pe.forEach((k) => peSet.add(k));
    }
  }
  if (!matched) {
    DEFAULT_ROS.forEach((k) => rosSet.add(k));
    DEFAULT_PE.forEach((k) => peSet.add(k));
  }
  const rosKeys = [...rosSet].slice(0, 4);
  const peKeys = [...peSet].slice(0, 7);
  for (const k of DEFAULT_ROS) if (rosKeys.length < 4 && !rosKeys.includes(k)) rosKeys.push(k);
  for (const k of DEFAULT_PE) if (peKeys.length < 7 && !peKeys.includes(k)) peKeys.push(k);
  return { ros: byKey(ROS_SYSTEMS, rosKeys), pe: byKey(PE_SYSTEMS, peKeys) };
}

/** A system's status pressed again clears it, as on the website. */
export function toggleStatus(data: SystemsData, key: string, status: Status): SystemsData {
  const current = data[`${key}_status`] || "";
  return { ...data, [`${key}_status`]: current === status ? "" : status };
}

/** A new suggestion may omit a system that the clinician has already documented. */
export function retainFindings(suggested: System[], previous: System[], data: SystemsData): System[] {
  const keys = new Set(suggested.map((s) => s.key));
  return [...suggested, ...previous.filter((s) => {
    if (keys.has(s.key) || !hasFinding(data, s.key)) return false;
    keys.add(s.key);
    return true;
  })];
}

export function hasFinding(data: SystemsData, key: string): boolean {
  return !!(data[`${key}_status`] || data[`${key}_note`]?.trim());
}

/** Fill only untouched rows. The explicit, confirmed Clear action also removes their notes. */
export function setAll(data: SystemsData, systems: System[], status: Status): SystemsData {
  const next = { ...data };
  for (const s of systems) {
    if (status && hasFinding(data, s.key)) continue;
    next[`${s.key}_status`] = status;
    if (!status) next[`${s.key}_note`] = "";
  }
  return next;
}

/** The text a note request carries for these systems (window.formatRosForAI). */
export function formatForAI(systems: System[], data: SystemsData, heading: string): string {
  const lines = [`${heading}:`];
  let hasAny = false;
  for (const sys of systems) {
    const status = data[`${sys.key}_status`] || "";
    if (!status) continue;
    hasAny = true;
    const note = data[`${sys.key}_note`] || "";
    if (status === "wnl") lines.push(`  ${sys.label}: NORMAL [domain: ${sys.detail}]`);
    else if (status === "abnormal") lines.push(`  ${sys.label}: ABNORMAL${note ? ` — ${note}` : ""} [domain: ${sys.detail}]`);
    else lines.push(`  ${sys.label}: ${heading === "Physical Examination" ? "Not examined" : "Not reviewed"}`);
  }
  return hasAny ? lines.join("\n") : "";
}
