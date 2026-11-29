// Lincoln Well-Child Quick Reference, as the website's Well Visit tab has
// it (public/components/wellvisit.html #wv-lincoln-reference): a fixed
// quick reference, not generated or fetched — kept here, word for word, so
// mobile/tests can hold it to that markup without a .tsx-aware test loader.
export const CARDS: { title: string; items: [string, string][] }[] = [
  {
    title: "Infancy", items: [
      ["Newborn", "POC visit; check for jaundice."],
      ["2 weeks", "weight gain, newborn screen, umbilicus check."],
      ["1 month", "maternal PHQ-9."],
      ["2 months", "Vaxelis, rotavirus, Prevnar."],
      ["4 months", "Vaxelis, rotavirus, Prevnar."],
      ["6 months", "routine vaccines and Prevnar; confirm rotavirus eligibility by product and age."],
      ["9 months", "SWYC; no routine vaccines noted."],
    ],
  },
  {
    title: "Toddler / Preschool", items: [
      ["12 months", "MMR, varicella, Hep A; CBC and lead."],
      ["15 months", "Pentacel, Prevnar, influenza."],
      ["18 months", "POSI, SWYC; Hep A second dose."],
      ["2 years", "POSI/SWYC; CBC and lead."],
      ["3 years", "blood pressure check and vision screening; BP is commonly missed and can be added on diagnosis."],
      ["4 years", "hearing and vision start; ProQuad and Kinrix."],
    ],
  },
  {
    title: "School Age / Adolescence", items: [
      ["Lipid screening", "AAP screening at 9-11 years and 17-21 years."],
      ["Depression screening", "begin at 12 years and older."],
      ["MenB", "discuss Bexsero/MenB at 16-23 years, preferably 16-18 years, when chosen or indicated."],
      ["Age ≥18 years", "Hep C testing."],
      ["Cervical cancer screening", "start Pap smear screening at 21 years."],
    ],
  },
  {
    title: "Catch-Up / Screening Reminders", items: [
      ["Influenza", "if a child 6 months through 8 years needs 2 doses, give doses 4 weeks apart."],
      ["Lead", "continue lead screening reminders through age 6 years; add diagnosis when needed."],
    ],
  },
];
