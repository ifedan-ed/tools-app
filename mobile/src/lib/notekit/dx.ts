// Diagnoses, as the website's note pages take them (public/js/shadess.js):
// the common pediatric codes as quick picks, ICD-10 search through the
// National Library of Medicine's Clinical Tables service (free, no sign-in,
// the same service the website calls), and the text a note request carries.
export type Dx = { code: string; name: string };

export const COMMON_DX: Dx[] = [
  { code: "Z00.129", name: "Routine child health exam, no abnormal findings" },
  { code: "Z00.121", name: "Routine child health exam, with abnormal findings" },
  { code: "J06.9", name: "Upper Respiratory Infection, NOS" },
  { code: "J02.9", name: "Acute pharyngitis, NOS" },
  { code: "J03.90", name: "Acute tonsillitis, NOS" },
  { code: "H66.90", name: "Otitis media, NOS" },
  { code: "J20.9", name: "Acute bronchitis" },
  { code: "J45.20", name: "Mild intermittent asthma, uncomplicated" },
  { code: "J45.30", name: "Mild persistent asthma" },
  { code: "A09", name: "Gastroenteritis/colitis" },
  { code: "L20.9", name: "Atopic dermatitis, NOS" },
  { code: "L30.9", name: "Dermatitis NOS" },
  { code: "R50.9", name: "Fever NOS" },
  { code: "R10.9", name: "Abdominal pain NOS" },
  { code: "R05.9", name: "Cough" },
  { code: "B34.9", name: "Viral infection NOS" },
  { code: "Z23", name: "Immunization encounter" },
  { code: "Z41.9", name: "Procedure for non-remedial reason" },
  { code: "K21.0", name: "GERD with esophagitis" },
  { code: "K21.9", name: "GERD without esophagitis" },
  { code: "F90.0", name: "ADHD, predominantly inattentive" },
  { code: "F90.2", name: "ADHD, combined type" },
  { code: "F41.1", name: "Generalized anxiety disorder" },
  { code: "F32.9", name: "Major depressive episode NOS" },
  { code: "E11.9", name: "Type 2 diabetes" },
  { code: "E03.9", name: "Hypothyroidism NOS" },
  { code: "M54.5", name: "Low back pain" },
  { code: "G43.909", name: "Migraine NOS" },
];

/** Up to twelve ICD-10-CM codes for a search of two characters or more. */
export async function searchIcd10(query: string): Promise<Dx[]> {
  if (!query || query.length < 2) return [];
  try {
    const res = await fetch(`https://clinicaltables.nlm.nih.gov/api/icd10cm/v3/search?sf=code,name&terms=${encodeURIComponent(query)}&maxList=12`);
    const data = await res.json();
    // [count, [codes], null, [[code, name], ...]]
    return ((data?.[3] || []) as [string, string][]).map(([code, name]) => ({ code, name }));
  } catch {
    return [];
  }
}

/** The list with a diagnosis added, unless it is already there. */
export function addDx(list: Dx[], dx: Dx): Dx[] {
  return list.some((d) => d.code === dx.code && d.name === dx.name) ? list : [...list, dx];
}

/** The text a note request carries (window.formatDxForAI), free text last. */
export function formatDxForAI(list: Dx[], freeText = ""): string {
  const lines = list.map((dx) => (dx.code ? `${dx.code} ` : "") + dx.name);
  if (freeText.trim()) lines.push(freeText.trim());
  return lines.length ? `Diagnoses:\n${lines.map((l) => `  - ${l}`).join("\n")}` : "";
}
