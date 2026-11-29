// The asthma assessment's rules (GINA 2026): which answers give which level
// of symptom control, which risk factors apply, what GINA suggests next
// (start, step up, stay, step down) with the step options and doses for the
// child's age band, when to refer, the action-plan reminder, and the severity
// of an acute exacerbation with its first steps. Pure: no page, no storage,
// no network. The website's Calculators tab (calculators/asthma-ui.js) and the
// phone app (a byte copy, mobile/scripts/sync-shared.js) both draw from it.
//
// Sources, cited by page in SOURCES and in every item below:
//   GINA 2026 Summary Guide (adults, adolescents, children 6-11): "SG p.N".
//   GINA 2026 Strategy Report, sections 10-12 (children 5 and under) and
//   Boxes 3-8 and 9-1: "Report p.N" (the printed page numbers).

export const BANDS = [
  { id: 'u5', label: '5 years and under', short: '≤5 y' },
  { id: '6-11', label: '6 to 11 years', short: '6–11 y' },
  { id: '12+', label: '12 years and over', short: '12+ y' },
];

export const SOURCES = {
  u5: 'GINA 2026 Strategy Report, children 5 years and younger: control and risk, Box 11-1 (p.204); treatment steps, Box 11-2 (p.207) and pp.209–211; low ICS doses, Box 11-3 (p.208); devices, Box 11-4 (p.212); action plans, pp.213–216; exacerbation severity, Box 12-1 (p.217); transfer, Box 12-3 (p.219); first treatment, Box 12-4 and pp.220–222; discharge, Box 12-6 (p.223); referral about the diagnosis, Box 10-5 (p.199).',
  '6-11': 'GINA 2026 Summary Guide: control and risk, Table 2 (p.12); uncontrolled asthma, Figure 2 (p.14); initial treatment, Table 4 (p.28); steps for 6–11 years, Figure 8 and pp.29–31; ICS doses, Table 6 (p.44); MART doses, Table 7 (p.45); action plans, pp.33–34; exacerbations, Figure 9 and pp.35–37. Referral: Strategy Report Box 3-8 (p.72). Oral corticosteroid doses: Strategy Report pp.174 and 183.',
  '12+': 'GINA 2026 Summary Guide: control and risk, Table 2 (p.12); uncontrolled asthma, Figure 2 (p.14); initial treatment, Table 3 (p.22); Track 1 and Track 2, Figures 5–7 and pp.23–27; ICS doses, Table 6 (p.44); AIR and MART doses, Table 7 (p.45); action plans, pp.33–34; exacerbations, Figure 9 and pp.35–37. Referral: Strategy Report Box 3-8 (p.72); red flags, Box 9-1 (p.172). Oral corticosteroid doses: Strategy Report p.174.',
};

export const DISCLAIMER = 'This supports, not replaces, clinical judgement.';

export function bandOf(id) {
  return BANDS.find((b) => b.id === id) || null;
}

// ── Symptom control: GINA's four questions over the past 4 weeks ─────────
// SG Table 2A (p.12) for 6 years and over; Report Box 11-1A (p.204) for 5
// and under. The reliever question counts SABA only: as-needed
// ICS-formoterol is left out (SG Table 2 footnote), and reliever taken
// before exercise never counts.
const QUESTIONS = {
  u5: [
    { id: 'day', text: 'Daytime asthma symptoms more than twice a week?' },
    { id: 'night', text: 'Any night waking or night coughing due to asthma?' },
    { id: 'reliever', text: 'SABA reliever needed more than twice a week?', note: 'Not counting reliever taken before exercise.' },
    { id: 'activity', text: 'Any activity limitation due to asthma?', note: 'Runs or plays less than other children, tires easily during walks or play.' },
  ],
  older: [
    { id: 'day', text: 'Daytime symptoms more than twice a week?' },
    { id: 'night', text: 'Any night waking due to asthma?' },
    { id: 'reliever', text: 'SABA reliever needed more than twice a week?', note: 'SABA only, not counting a dose before exercise. Left out when the reliever is ICS-formoterol.' },
    { id: 'activity', text: 'Any activity limitation due to asthma?' },
  ],
};

export function controlQuestions(band) {
  return band === 'u5' ? QUESTIONS.u5 : QUESTIONS.older;
}

/** Whether the reliever question counts: not when the child's reliever is ICS-formoterol (6 and over). */
export function relieverQuestionCounts(band, reliever) {
  return !(band !== 'u5' && reliever === 'ics-formoterol');
}

export const CONTROL_LEVELS = {
  well: { id: 'well', label: 'Well controlled', tone: 'good' },
  partly: { id: 'partly', label: 'Partly controlled', tone: 'warn' },
  uncontrolled: { id: 'uncontrolled', label: 'Uncontrolled', tone: 'bad' },
};

/**
 * The level of symptom control from the four answers (true = yes, false =
 * no, null = not answered yet): none of them well controlled, 1–2 partly,
 * 3–4 uncontrolled. With the reliever question left out (ICS-formoterol
 * reliever), 3 of 3 is uncontrolled. Level null until every counted
 * question is answered.
 */
export function assessControl(band, answers, reliever) {
  const a = answers || {};
  const ids = controlQuestions(band).map((q) => q.id).filter((id) => id !== 'reliever' || relieverQuestionCounts(band, reliever));
  let yes = 0;
  let answered = 0;
  for (const id of ids) {
    if (a[id] === true) { yes++; answered++; } else if (a[id] === false) answered++;
  }
  const total = ids.length;
  let level = null;
  if (answered === total) level = yes === 0 ? 'well' : yes >= 3 ? 'uncontrolled' : 'partly';
  return { level, yes, answered, total, counted: ids };
}

// ── Risk factors ─────────────────────────────────────────────────────────
// SG Table 2B (p.12); Report Box 11-1B (p.204). "Uncontrolled symptoms" is
// not a box: it follows from the control answers.
const RISKS = {
  u5: {
    exacerbation: [
      { id: 'severe-episode', text: 'One or more severe episodes in the past year (ED visit, admission or a course of OCS)', severe: true },
      { id: 'season', text: 'The start of the child’s usual flare-up season (especially autumn)' },
      { id: 'indoor', text: 'Indoor exposures: tobacco smoke, indoor air pollution, house dust mite, cockroach, pets or mould' },
      { id: 'psychosocial', text: 'Major psychological or socio-economic problems for the child or family' },
      { id: 'adherence', text: 'Poor adherence to ICS, or incorrect inhaler technique' },
      { id: 'outdoor', text: 'Outdoor air pollution (NO₂, particles)' },
    ],
    airflow: [
      { id: 'severe-admissions', text: 'Severe asthma with several hospitalizations' },
      { id: 'bronchiolitis', text: 'History of bronchiolitis' },
    ],
  },
  older: {
    exacerbation: [
      { id: 'saba-overuse', text: 'Over-use of SABA (3 or more 200-dose canisters a year)' },
      { id: 'inadequate-ics', text: 'Inadequate ICS: none, poor adherence or incorrect technique' },
      { id: 'conditions', text: 'Obesity, chronic rhinosinusitis, GERD, confirmed food allergy, or pregnancy' },
      { id: 'exposures', text: 'Exposure to allergens (if sensitized), smoking, vaping or air pollution' },
      { id: 'psychosocial', text: 'Major psychological or socio-economic problems' },
      { id: 'lung-function', text: 'Poor lung function (FEV₁ under 60% predicted) or a large bronchodilator response' },
      { id: 'type2', text: 'Type 2 markers: higher blood eosinophils or high FeNO' },
      { id: 'severe-exacerbation', text: 'Severe exacerbation in the past year', severe: true },
      { id: 'icu', text: 'Ever intubated or in intensive care for asthma', severe: true },
    ],
    airflow: [
      { id: 'preterm', text: 'Preterm birth, low birth weight or rapid infant weight gain; frequent productive cough' },
      { id: 'no-ics-severe', text: 'No ICS despite a history of severe exacerbations' },
      { id: 'smoke-chemicals', text: 'Exposure to tobacco smoke or noxious chemicals' },
      { id: 'low-fev1', text: 'Low FEV₁ at diagnosis' },
      { id: 'eosinophils', text: 'High eosinophils in sputum or blood' },
    ],
  },
};

export function riskFactors(band) {
  return band === 'u5' ? RISKS.u5 : RISKS.older;
}

// ── Comorbidities ────────────────────────────────────────────────────────
// SG p.11 and Figure 2 (p.14); for 5 and under, Report p.206 (allergic
// rhinitis) and Box 10-4 (p.199, other diagnoses).
const COMORBIDITIES = {
  u5: [
    { id: 'rhinitis', text: 'Allergic rhinitis' },
    { id: 'other-cause', text: 'Symptoms that may have another cause (reflux, foreign body, malacia, cardiac and others)' },
  ],
  older: [
    { id: 'rhinitis', text: 'Rhinitis' },
    { id: 'rhinosinusitis', text: 'Chronic rhinosinusitis', risk: 'conditions' },
    { id: 'gerd', text: 'GERD', risk: 'conditions' },
    { id: 'obesity', text: 'Obesity', risk: 'conditions' },
    { id: 'osa', text: 'Obstructive sleep apnoea' },
    { id: 'mood', text: 'Depression or anxiety' },
    { id: 'food-allergy', text: 'Confirmed food allergy', risk: 'conditions' },
  ],
};

export function comorbidities(band) {
  return band === 'u5' ? COMORBIDITIES.u5 : COMORBIDITIES.older;
}

// ── Relievers and current treatment steps ────────────────────────────────

const RELIEVERS = {
  u5: [{ id: 'saba', label: 'SABA (salbutamol)' }],
  '6-11': [
    { id: 'ics-formoterol', label: 'ICS-formoterol' },
    { id: 'ics-saba', label: 'ICS-SABA, or ICS taken with each SABA' },
    { id: 'saba', label: 'SABA alone' },
  ],
  '12+': [
    { id: 'ics-formoterol', label: 'ICS-formoterol (Track 1)' },
    { id: 'ics-saba', label: 'ICS-SABA (Track 2)' },
    { id: 'saba', label: 'SABA (Track 2)' },
  ],
};

export function relievers(band) {
  return RELIEVERS[band] || [];
}

/** 12 and over: Track 1 when the reliever is ICS-formoterol, Track 2 with ICS-SABA or SABA (SG p.21). */
export function trackOf(band, reliever) {
  if (band !== '12+') return null;
  if (reliever === 'ics-saba' || reliever === 'saba') return 2;
  return 1;
}

// The steps, as GINA draws them for each band. Track 1 draws Steps 1–2 as
// one step (as-needed ICS-formoterol), kept here as step 2.
const STEP_LABELS = {
  u5: {
    1: 'Step 1 · as-needed SABA only',
    2: 'Step 2 · daily low-dose ICS',
    3: 'Step 3 · double the low ICS dose',
    4: 'Step 4 · controller and specialist care',
  },
  '6-11': {
    1: 'Step 1 · as-needed ICS-formoterol or ICS-SABA',
    2: 'Step 2 · daily low-dose ICS',
    3: 'Step 3 · low-dose ICS-LABA, medium-dose ICS or low-dose MART',
    4: 'Step 4 · medium-dose ICS-LABA or low-dose MART',
    5: 'Step 5 · referred, add-on therapy',
  },
  t1: {
    2: 'Steps 1–2 · as-needed ICS-formoterol',
    3: 'Step 3 · low-dose MART',
    4: 'Step 4 · medium-dose MART',
    5: 'Step 5 · add-on LAMA, biologic, specialist',
  },
  t2: {
    1: 'Step 1 · as-needed ICS-SABA (or ICS with each SABA)',
    2: 'Step 2 · daily low-dose ICS',
    3: 'Step 3 · low-dose ICS-LABA',
    4: 'Step 4 · medium-dose ICS-LABA',
    5: 'Step 5 · add-on LAMA, biologic, specialist',
  },
};

function labelsFor(band, reliever) {
  if (band === '12+') return trackOf(band, reliever) === 1 ? STEP_LABELS.t1 : STEP_LABELS.t2;
  return STEP_LABELS[band];
}

/** The current-treatment choices: 'none' first, then the band's steps. */
export function currentSteps(band, reliever) {
  const labels = labelsFor(band, reliever);
  const none = band === 'u5' ? 'No regular treatment yet' : 'No ICS-containing treatment (SABA alone or nothing)';
  return [{ id: 'none', label: none }].concat(Object.keys(labels).map((k) => ({ id: Number(k), label: labels[k] })));
}

function stepRange(band, reliever) {
  const keys = Object.keys(labelsFor(band, reliever)).map(Number);
  return { min: Math.min.apply(null, keys), max: Math.max.apply(null, keys) };
}

/** A step chosen under one track may not exist under another (Track 1 has no Step 1): moved to the nearest. */
export function normalizeStep(band, reliever, step) {
  if (step === 'none' || step == null) return step;
  const { min, max } = stepRange(band, reliever);
  return Math.min(max, Math.max(min, Number(step)));
}

// ── What each step holds, with GINA's doses ──────────────────────────────

const ICS_DOSES = {
  // SG Table 6 (p.44), total daily metered dose in mcg.
  older12: {
    title: 'ICS total daily dose, adults and adolescents (mcg)',
    rows: [
      ['Beclometasone dipropionate, pMDI', '200–500', '>500–1000'],
      ['Beclometasone dipropionate, extrafine', '100–200', '>200–400'],
      ['Budesonide, DPI or pMDI', '200–400', '>400–800'],
      ['Ciclesonide, pMDI extrafine', '80–160', '>160–320'],
      ['Fluticasone propionate, DPI or pMDI', '100–250', '>250–500'],
    ],
    source: 'SG Table 6, p.44',
  },
  '6-11': {
    title: 'ICS total daily dose, children 6–11 years (mcg)',
    rows: [
      ['Beclometasone dipropionate, pMDI', '100–200', '>200–400'],
      ['Beclometasone dipropionate, extrafine', '50–100', '>100–200'],
      ['Budesonide, DPI', '100–200', '>200–400'],
      ['Budesonide, nebules', '250–500', '>500–1000'],
      ['Ciclesonide, pMDI extrafine', '80', '>80–160'],
      ['Fluticasone propionate, DPI or pMDI', '50–100', '>100–200'],
    ],
    source: 'SG Table 6, p.44',
  },
  // Report Box 11-3 (p.208): low doses only; "medium" for this age is double.
  u5: {
    title: 'Low daily ICS dose, children 5 and under (mcg); Step 3 doubles it',
    rows: [
      ['Beclometasone dipropionate, pMDI standard particle (5 y and over)', '100', '200'],
      ['Beclometasone dipropionate, pMDI extrafine (5 y and over)', '50', '100'],
      ['Budesonide, nebulized (1 y and over)', '500', '1000'],
      ['Fluticasone propionate, pMDI (4 y and over)', '50', '100'],
      ['Mometasone furoate, pMDI (5 y and over)', '100', '200'],
    ],
    source: 'Report Box 11-3, p.208',
  },
};

export function icsDoseTable(band) {
  return band === 'u5' ? ICS_DOSES.u5 : band === '6-11' ? ICS_DOSES['6-11'] : ICS_DOSES.older12;
}

// Each step's options: the preferred one first, then the others GINA lists.
// `dose` is the inhaler regimen as GINA gives it.
const STEP_PLANS = {
  t1: {
    2: {
      title: 'Steps 1–2: as-needed low-dose ICS-formoterol (AIR-only)',
      options: [
        { text: 'Budesonide-formoterol 160/4.5 mcg (200/6 metered) or beclometasone-formoterol 100/6 mcg, DPI or pMDI', dose: '1 inhalation whenever needed; another after a few minutes if needed. Also before exercise or allergen exposure.', preferred: true },
      ],
      source: 'SG Figure 6 (p.24), Table 7 (p.45)',
    },
    3: {
      title: 'Step 3: low-dose maintenance-and-reliever therapy (MART)',
      options: [
        { text: 'Budesonide-formoterol 160/4.5 mcg or beclometasone-formoterol 100/6 mcg', dose: '1 inhalation twice (or once) daily, plus 1 whenever needed.', preferred: true },
      ],
      source: 'SG Figure 6 (p.24), Table 7 (p.45)',
    },
    4: {
      title: 'Step 4: medium-dose MART',
      options: [
        { text: 'Budesonide-formoterol 160/4.5 mcg or beclometasone-formoterol 100/6 mcg', dose: '2 inhalations twice daily, plus 1 whenever needed.', preferred: true },
      ],
      source: 'SG Figure 6 (p.24), Table 7 (p.45)',
    },
    5: {
      title: 'Step 5: refer for phenotyping and add-on treatment',
      options: [
        { text: 'Continue MART (2 inhalations twice daily, plus 1 whenever needed)', preferred: true },
        { text: 'Add-on LAMA; consider a trial of high-dose maintenance ICS-formoterol' },
        { text: 'Biologics by phenotype: anti-IgE, anti-IL5/5R, anti-IL4Rα, anti-TSLP (check local eligibility)' },
      ],
      source: 'SG Figure 5 (p.23), p.26, Table 7 (p.45)',
    },
    note: 'Seek medical care if more than 12 inhalations are needed in 24 hours (SG Table 7, p.45).',
  },
  t2: {
    1: {
      title: 'Step 1: as-needed low-dose ICS-SABA',
      options: [
        { text: 'As-needed ICS-SABA (budesonide-salbutamol 100/100 mcg, 2 inhalations)', preferred: true },
        { text: 'If SABA is the only reliever: a low dose of ICS each time SABA is taken' },
      ],
      source: 'SG Figure 7 (p.25), p.34',
    },
    2: {
      title: 'Step 2: daily low-dose ICS',
      options: [{ text: 'Low-dose maintenance ICS, plus as-needed ICS-SABA (or SABA)', ics: 'low', preferred: true }],
      source: 'SG Figure 7 (p.25), Table 6 (p.44)',
    },
    3: {
      title: 'Step 3: low-dose ICS-LABA',
      options: [{ text: 'Low-dose maintenance ICS-LABA, plus as-needed ICS-SABA (or SABA)', ics: 'low', preferred: true }],
      source: 'SG Figure 7 (p.25), Table 6 (p.44)',
    },
    4: {
      title: 'Step 4: medium-dose ICS-LABA',
      options: [{ text: 'Medium-dose maintenance ICS-LABA, plus as-needed ICS-SABA (or SABA)', ics: 'medium', preferred: true }],
      source: 'SG Figure 7 (p.25), Table 6 (p.44)',
    },
    5: {
      title: 'Step 5: refer for phenotyping and add-on treatment',
      options: [
        { text: 'Add-on LAMA; consider high-dose ICS-LABA, limited to 3–6 months if possible', preferred: true },
        { text: 'Biologics by phenotype: anti-IgE, anti-IL5/5R, anti-IL4Rα, anti-TSLP (check local eligibility)' },
      ],
      source: 'SG Figure 5 (p.23), p.26',
    },
    note: 'Before a regimen with a SABA reliever, check the patient is likely to take ICS every day; Track 1 (ICS-formoterol reliever) is preferred because it lowers the risk of severe exacerbations (SG pp.21, 26).',
  },
  '6-11': {
    1: {
      title: 'Step 1: as-needed anti-inflammatory reliever',
      options: [
        { text: 'As-needed low-dose ICS-formoterol: budesonide-formoterol 80/4.5 mcg (100/6 metered) or beclometasone-formoterol 100/6 mcg', dose: '1 inhalation as needed.', preferred: true },
        { text: 'Or as-needed low-dose ICS-SABA, or low-dose ICS taken whenever SABA is taken' },
      ],
      source: 'SG Figure 8 (p.29), p.30, Table 7 (p.45)',
    },
    2: {
      title: 'Step 2: daily low-dose ICS',
      options: [
        { text: 'Daily low-dose ICS, plus as-needed ICS-SABA or SABA', ics: 'low', preferred: true },
        { text: 'Other: daily LTRA (less effective; warn about montelukast’s mental-health effects)' },
      ],
      source: 'SG Figure 8 (p.29), pp.30–31',
    },
    3: {
      title: 'Step 3: one of three options',
      options: [
        { text: 'Low-dose ICS-formoterol MART', dose: '1 inhalation once daily, plus 1 as needed.', preferred: true },
        { text: 'Low-dose ICS-LABA daily, plus as-needed reliever', ics: 'low' },
        { text: 'Medium-dose ICS daily, plus as-needed reliever', ics: 'medium' },
      ],
      source: 'SG Figure 8 (p.29), p.30, Table 7 (p.45)',
    },
    4: {
      title: 'Step 4: consider referral to a paediatric asthma expert',
      options: [
        { text: 'Low-dose ICS-formoterol MART at the Step 4 dose', dose: '1 inhalation twice daily, plus 1 as needed.', preferred: true },
        { text: 'Medium-dose ICS-LABA daily, plus as-needed reliever', ics: 'medium' },
        { text: 'Other: add tiotropium or LTRA' },
      ],
      source: 'SG Figure 8 (p.29), pp.30–31, Table 7 (p.45)',
    },
    5: {
      title: 'Step 5: refer for phenotypic assessment',
      options: [
        { text: 'Higher-dose ICS-LABA, or add-on therapy after referral: tiotropium, anti-IgE, anti-IL5, anti-IL4Rα', preferred: true },
        { text: 'MART is not recommended at Step 5' },
      ],
      source: 'SG Figure 8 (p.29), p.30, Table 7 (p.45)',
    },
    note: 'With ICS-formoterol, seek medical care if more than 8 inhalations are needed in 24 hours (SG Table 7, p.45). Stepping up from as-needed ICS-formoterol, the next step is low-dose MART (SG p.30).',
  },
  u5: {
    1: {
      title: 'Step 1: as-needed SABA',
      options: [
        { text: 'Salbutamol by pMDI and spacer as needed', preferred: true },
        { text: 'Other: intermittent short course of ICS at the onset of a viral illness' },
      ],
      source: 'Report Box 11-2 (p.207), p.209',
    },
    2: {
      title: 'Step 2: daily low-dose ICS for at least 2–3 months',
      options: [
        { text: 'Daily low-dose ICS (table below), plus as-needed SABA', ics: 'low', preferred: true },
        { text: 'Other: daily LTRA (warn about montelukast’s effects on sleep and behaviour), or intermittent short-course ICS at the onset of respiratory illness' },
      ],
      source: 'Report Box 11-2 (p.207), pp.209–210',
    },
    3: {
      title: 'Step 3: double the low daily ICS dose',
      options: [
        { text: 'Double the low daily ICS dose, plus as-needed SABA; reassess after 2–3 months', ics: 'medium', preferred: true },
        { text: 'Consider referral for expert assessment' },
      ],
      source: 'Report Box 11-2 (p.207), p.210',
    },
    4: {
      title: 'Step 4: continue controller and refer for expert assessment',
      options: [
        { text: 'Continue the controller and refer; the specialist may add LTRA, LAMA or ICS-LABA', preferred: true },
        { text: 'No studies of MART in children under 5' },
      ],
      source: 'Report Box 11-2 (p.207), pp.210–211',
    },
    note: 'Device: pMDI with a valved spacer and face mask at 0–3 years, with a mouthpiece at 4–5 years; 5–6 breaths per puff (Report Box 11-4, p.212).',
  },
};

function planKey(band, reliever) {
  if (band === '12+') return trackOf(band, reliever) === 1 ? 't1' : 't2';
  return band;
}

/** A step's plan (title, options with doses, source) for the band and reliever. */
export function stepPlan(band, reliever, step) {
  const plans = STEP_PLANS[planKey(band, reliever)];
  const plan = plans && plans[step];
  if (!plan) return null;
  return { step, label: labelsFor(band, reliever)[step], title: plan.title, options: plan.options, source: plan.source, note: plans.note || null };
}

// ── Initial treatment for someone on no ICS-containing treatment ─────────
// SG Table 3 (p.22) for 12 and over, Table 4 (p.28) for 6–11; Report p.209
// for 5 and under (Step 2 when not well controlled or after a severe
// episode, otherwise Step 1).
const INITIAL = {
  '12+': [
    { when: 'Infrequent symptoms (2 days a week or less)', t1: 'As-needed low-dose ICS-formoterol', t2: 'As-needed low-dose ICS+SABA', step1: 2, step2: 1 },
    { when: 'Symptoms less than 3–5 days a week, normal or mildly reduced lung function', t1: 'As-needed low-dose ICS-formoterol', t2: 'Daily low-dose ICS, plus ICS-SABA or SABA as needed', step1: 2, step2: 2 },
    { when: 'Symptoms most days, or night waking once a week or more, or low lung function', t1: 'Low-dose ICS-formoterol MART', t2: 'Daily low-dose ICS-LABA, plus ICS-SABA or SABA', step1: 3, step2: 3 },
    { when: 'Daily symptoms or night waking once a week or more, with low lung function or a recent exacerbation', t1: 'Medium-dose ICS-formoterol MART', t2: 'Daily medium-dose ICS-LABA, plus ICS-SABA or SABA', step1: 4, step2: 4 },
  ],
  '6-11': [
    { when: 'Infrequent symptoms (2 days a week or less)', text: 'As-needed low-dose ICS-formoterol, or as-needed low-dose ICS-SABA, or low-dose ICS whenever SABA is taken', step: 1 },
    { when: 'Symptoms 3–4 days a week', text: 'Daily low-dose ICS, plus as-needed SABA or ICS-SABA', step: 2 },
    { when: 'Symptoms most days, or waking once a week or more, or low lung function', text: 'Low-dose ICS (or medium-dose ICS) daily plus reliever, or low-dose ICS-formoterol MART', step: 3 },
    { when: 'Daily symptoms or waking once a week or more, with low lung function or a recent exacerbation', text: 'Medium-dose ICS-LABA plus SABA, or low-dose ICS-formoterol MART', step: 4 },
  ],
};

export function initialTreatmentRows(band) {
  return INITIAL[band] || [];
}

// ── Checks before stepping up ────────────────────────────────────────────

const CHECKS = {
  older: [
    'Watch the inhaler being used and correct it against a device checklist',
    'Ask about adherence and what gets in the way, without blame',
    'Confirm the diagnosis (lung function during symptoms; consider Type 2 biomarkers)',
    'Remove risk factors: smoking or vaping, beta-blockers, NSAIDs, allergen exposure',
    'Manage comorbidities: rhinitis, obesity, GERD, depression or anxiety',
  ],
  u5: [
    'Confirm the symptoms are asthma and not another condition (Report Box 10-4, p.199)',
    'Check and correct inhaler technique; consider another device',
    'Confirm good adherence to the prescribed dose',
    'Ask about exposures: allergens, tobacco smoke',
    'Consider trying the other option for the same step first',
  ],
};

export function stepUpChecks(band) {
  if (band === 'u5') return { items: CHECKS.u5, source: 'Report pp.210–211' };
  const items = CHECKS.older.slice();
  if (band === '12+') items.push('Switch to GINA Track 1 (ICS-formoterol reliever) if available');
  return { items, source: 'SG Figure 2, p.14' };
}

// ── Referral ─────────────────────────────────────────────────────────────

const REFER_LIST = {
  older: [
    'Diagnosis unclear, or features of chronic infection or a cardiac or other non-pulmonary cause',
    'Symptoms uncontrolled, ongoing exacerbations or low lung function despite good technique and adherence on Step 4',
    'Frequent urgent care: several ED or urgent visits',
    'Near-fatal asthma ever (ICU or ventilation), or anaphylaxis or confirmed food allergy with asthma',
    'Significant side-effects, long-term OCS, or 2 or more OCS courses a year',
    'Suspected occupational asthma, aspirin-exacerbated respiratory disease or ABPA',
  ],
  '6-11': [
    'Doubts about the diagnosis (for example, poor response in a child born preterm)',
    'Uncontrolled despite medium-dose ICS with good technique and adherence',
    'Suspected side-effects of treatment, such as growth delay',
    'Concerns about the child’s welfare',
  ],
  u5: [
    'Failure to thrive, or symptoms from birth or very early',
    'Vomiting with the respiratory symptoms',
    'Continuous wheeze, recurrent stridor or a barking cough (airway malacia)',
    'No response to asthma medicines (ICS, oral steroids or SABA)',
    'No link with typical triggers such as viral colds',
    'Focal lung or cardiovascular signs, or finger clubbing',
    'SpO₂ under 95% when awake, outside an exacerbation',
  ],
};

function referral(input, level) {
  const { band, step } = input;
  const reasons = [];
  const risks = new Set(input.risks || []);
  const comorb = new Set(input.comorbidities || []);
  const notWell = level === 'partly' || level === 'uncontrolled';
  if (band === 'u5') {
    if (step === 4) reasons.push('On Step 4: continue the controller and refer for expert assessment (Report p.210).');
    else if (step === 3 && notWell) reasons.push('Not well controlled on double the low ICS dose: refer for expert assessment (Report p.210).');
    else if (step === 3) reasons.push('On Step 3: consider referral for expert assessment (Report Box 11-2, p.207).');
    if (comorb.has('other-cause')) reasons.push('Features suggesting another diagnosis: refer for further investigation (Report Box 10-5, p.199).');
    return { now: reasons.length > 0, reasons, list: REFER_LIST.u5, source: 'Report Box 10-5 (p.199), Box 11-2 (p.207), pp.210, 223' };
  }
  if (typeof step === 'number' && step >= 4 && notWell) reasons.push('Not well controlled on Step 4 or above: refer for expert advice (SG p.14; Report Box 3-8, p.72).');
  else if (band === '6-11' && step === 4) reasons.push('Needing Step 4 to stay controlled: consider a paediatric asthma expert (SG p.30).');
  if (step === 5) reasons.push('Step 5 belongs with a specialist: phenotyping and add-on treatment (SG pp.26, 30).');
  if (risks.has('icu')) reasons.push('Near-fatal asthma in the past (ICU or intubation) is a reason to refer (Report Box 3-8, p.72).');
  if (comorb.has('food-allergy')) reasons.push('Asthma with confirmed food allergy or anaphylaxis is a reason to refer (Report Box 3-8, p.72).');
  const list = band === '6-11' ? REFER_LIST.older.concat(REFER_LIST['6-11']) : REFER_LIST.older;
  return { now: reasons.length > 0, reasons, list, source: 'Report Box 3-8 (p.72); SG pp.14, 30' };
}

// ── Action-plan reminder ─────────────────────────────────────────────────

export function actionPlan(band, reliever, step) {
  const base = 'Give a written, digital or pictorial action plan: usual medicines, when and how to increase them, and how to get urgent care.';
  if (band === 'u5') {
    return {
      items: [
        base,
        'At home: salbutamol 2 puffs by pMDI and spacer, one puff at a time; repeat up to twice more, 20 minutes apart, if needed.',
        'Urgent care at once if distressed (severe breathlessness, retractions, cyanosis), drowsy, not relieved by SABA, or relief lasts under 4 hours.',
        'Same-day care if 4 or more puffs are needed within 4 hours, or SABA more than 3 times in 12 hours.',
        'Parent-started oral corticosteroids are not recommended.',
      ],
      source: 'Report pp.206, 213–216',
    };
  }
  const items = [base];
  const max = band === '6-11' ? 8 : 12;
  if (reliever === 'ics-formoterol') {
    items.push('Take extra ICS-formoterol inhalations whenever needed' + (typeof step === 'number' && step >= 3 ? ', and keep taking the usual maintenance doses.' : '.'));
    items.push('Get medical care if symptoms worsen quickly, are not better after 2–3 days, or more than ' + max + ' inhalations are needed in 24 hours.');
  } else if (reliever === 'ics-saba') {
    items.push('Take extra ICS-SABA (2 inhalations of budesonide-salbutamol each time) and continue usual maintenance treatment.');
    items.push('Get medical care if deteriorating quickly, not better after 2–3 days, or ICS-SABA is needed more than 6 times in a day.');
  } else {
    items.push('Take SABA when needed (not regularly) and increase ICS-containing maintenance for at least 1–2 weeks.');
    items.push('Get medical care if SABA is needed again within 3 hours, or symptoms worsen quickly or do not improve.');
  }
  return { items, source: 'SG pp.21, 33–34, Table 7 (p.45)' };
}

// ── The assessment ───────────────────────────────────────────────────────

/** The risk ids that apply: the ticked ones, plus those that follow from other answers. */
export function effectiveRisks(input, level) {
  const out = new Set(input.risks || []);
  if (input.band !== 'u5') {
    for (const c of comorbidities(input.band)) if (c.risk && (input.comorbidities || []).includes(c.id)) out.add(c.risk);
    if (input.adherence === false || input.technique === false || input.step === 'none') out.add('inadequate-ics');
  } else if (input.adherence === false || input.technique === false) {
    out.add('adherence');
  }
  if (level === 'uncontrolled') out.add('uncontrolled');
  return out;
}

function riskSummary(input, level) {
  const ids = effectiveRisks(input, level);
  const groups = riskFactors(input.band);
  const pick = (list) => list.filter((r) => ids.has(r.id));
  const exacerbation = pick(groups.exacerbation);
  if (ids.has('uncontrolled')) exacerbation.unshift({ id: 'uncontrolled', text: 'Uncontrolled asthma symptoms', severe: true });
  const airflow = pick(groups.airflow);
  const severe = exacerbation.some((r) => r.severe);
  const tone = severe || exacerbation.length >= 2 ? 'bad' : exacerbation.length || airflow.length ? 'warn' : 'good';
  let text;
  if (!exacerbation.length && !airflow.length) text = 'No risk factors ticked';
  else {
    const parts = [];
    if (exacerbation.length) parts.push(exacerbation.length + ' for exacerbations');
    if (airflow.length) parts.push(airflow.length + ' for persistent airflow limitation');
    text = parts.join(', ');
  }
  return { exacerbation, airflow, severe, tone, text };
}

const ACTIONS = {
  start: { id: 'start', label: 'Start ICS-containing treatment', tone: 'warn' },
  'start-u5': { id: 'start-u5', label: 'Start treatment', tone: 'warn' },
  'step-up': { id: 'step-up', label: 'Step up', tone: 'bad' },
  'consider-step-up': { id: 'consider-step-up', label: 'Consider stepping up', tone: 'warn' },
  'fix-first': { id: 'fix-first', label: 'Fix technique and adherence first', tone: 'warn' },
  stay: { id: 'stay', label: 'Stay on this step', tone: 'good' },
  'step-down': { id: 'step-down', label: 'Consider stepping down', tone: 'good' },
};

/**
 * The full assessment. `input`:
 *   band: 'u5' | '6-11' | '12+'
 *   control: { day, night, reliever, activity } each true / false / null
 *   risks: ids from riskFactors(band) (either group)
 *   reliever: 'ics-formoterol' | 'ics-saba' | 'saba' | null
 *   step: 'none' | a step number from currentSteps(band, reliever) | null
 *   adherence, technique: true (good) / false (problem) / null
 *   comorbidities: ids from comorbidities(band)
 *   stable: true when well controlled for the last 2–3 months
 * Returns null until a band is chosen.
 */
export function assessAsthma(input) {
  if (!input || !bandOf(input.band)) return null;
  const band = input.band;
  const reliever = band === 'u5' ? 'saba' : input.reliever || null;
  const step = normalizeStep(band, reliever, input.step == null ? null : input.step);
  const inp = Object.assign({}, input, { reliever, step });
  const control = assessControl(band, input.control, reliever);
  const level = control.level;
  const risk = riskSummary(inp, level);
  const track = trackOf(band, reliever);
  const { min, max } = stepRange(band, reliever);
  const checksFailed = input.adherence === false || input.technique === false;
  const severeRisk = risk.exacerbation.some((r) => r.severe && r.id !== 'uncontrolled');

  let action = null;
  let target = null;
  const reasons = [];

  if (level && step != null) {
    if (step === 'none') {
      if (band === 'u5') {
        const needsIcs = level !== 'well' || (input.risks || []).includes('severe-episode');
        action = 'start-u5';
        target = needsIcs ? 2 : 1;
        reasons.push(needsIcs
          ? 'Not well controlled, or a severe episode in the past year: daily low-dose ICS is the preferred start, for at least 2–3 months (Report p.209).'
          : 'Well controlled with no severe episode: as-needed SABA may be all that is needed; symptoms more than twice a week call for a trial of ICS (Report p.209).');
      } else {
        action = 'start';
        reasons.push((band === '12+' ? 'Adults and adolescents' : 'Children 6–11 years') + ' should not be treated with SABA alone; everyone needs ICS-containing treatment (SG pp.21, 28).');
        const recent = (input.risks || []).includes('severe-exacerbation');
        const row = level === 'well' ? 0 : level === 'partly' ? 1 : recent ? 3 : 2;
        const r = INITIAL[band][row];
        target = band === '12+' ? (track === 1 ? r.step1 : r.step2) : r.step;
        reasons.push('Starting point by symptoms: ' + r.when.charAt(0).toLowerCase() + r.when.slice(1) + '. Check the row against how often symptoms really occur.');
      }
    } else if (level === 'well') {
      if (input.stable === true && !severeRisk) {
        action = 'step-down';
        target = step > min ? step - 1 : step;
        reasons.push('Well controlled for 2–3 months: find the lowest step that controls symptoms and exacerbations (' + (band === 'u5' ? 'Report p.202' : 'SG pp.27, 31') + ').');
        if (step === min) reasons.push(band === '12+' ? 'Already on the lowest step. Do not stop ICS completely in adolescents or adults (SG p.27).' : 'Already on the lowest step.');
        if (band === 'u5') reasons.push('Review 3–6 weeks after stepping down, and reassess the need for a controller every 3–6 months (Report p.211).');
        else reasons.push('Pick a good time (no infection, not travelling), record control and lung function, give an action plan and review; wait 2–3 months before stepping down again (SG p.27).');
        if (band === '12+') reasons.push('Reduce the maintenance ICS dose by 25–50% (SG p.27).');
      } else {
        action = 'stay';
        target = step;
        if (severeRisk) reasons.push('Symptoms are well controlled, but a severe exacerbation risk is present: hold off stepping down and treat the risk factors (SG p.27).');
        else reasons.push('Well controlled. Consider stepping down once control has held for 2–3 months (' + (band === 'u5' ? 'Report p.202' : 'SG pp.18, 27') + ').');
      }
    } else {
      action = checksFailed ? 'fix-first' : level === 'uncontrolled' ? 'step-up' : 'consider-step-up';
      target = step < max ? step + 1 : step;
      if (checksFailed) reasons.push('Correct ' + [input.technique === false ? 'inhaler technique' : null, input.adherence === false ? 'adherence' : null].filter(Boolean).join(' and ') + ' before stepping up; then reassess (' + (band === 'u5' ? 'Report p.211' : 'SG pp.14, 22') + ').');
      reasons.push(level === 'uncontrolled' ? (band === 'u5' ? 'Poor symptom control raises the risk of exacerbations (Report p.203).' : 'Uncontrolled symptoms carry a high risk of exacerbations (SG p.11).') : 'Partly controlled: a step up can be considered, after the checks below.');
      if (band === 'u5') reasons.push('Step up only after 2–3 months on the current treatment with good technique and adherence (Report pp.210–211).');
      if (step === max) reasons.push('Already on the top step: refer for expert assessment.');
    }
  }

  const current = typeof step === 'number' ? stepPlan(band, reliever, step) : null;
  const plan = target != null ? stepPlan(band, reliever, target) : null;
  const notes = [];
  if (band === '12+' && track === 2) notes.push('GINA Track 1 (ICS-formoterol as the reliever, MART at Steps 3–5) is preferred: fewer severe exacerbations and one inhaler (SG p.21).');
  if (band !== 'u5' && (input.comorbidities || []).includes('rhinitis')) notes.push('Treat rhinitis; intranasal corticosteroids for allergic rhinitis (SG p.32).');

  const answers = {
    control: controlQuestions(band).map((q) => ({ id: q.id, text: q.text, answer: input.control ? (input.control[q.id] == null ? null : input.control[q.id]) : null, counted: control.counted.includes(q.id) })),
    reliever: reliever ? (relievers(band).find((r) => r.id === reliever) || {}).label || null : null,
    stepLabel: step === 'none' ? currentSteps(band, reliever)[0].label : (current ? current.label : null),
    technique: input.technique == null ? null : input.technique,
    adherence: input.adherence == null ? null : input.adherence,
    comorbidities: comorbidities(band).filter((c) => (input.comorbidities || []).includes(c.id)).map((c) => c.text),
    stable: input.stable == null ? null : input.stable,
  };

  return {
    band,
    reliever,
    track,
    step,
    answers,
    control: Object.assign({}, control, level ? CONTROL_LEVELS[level] : {}),
    risk,
    action: action ? Object.assign({ reasons }, ACTIONS[action]) : null,
    current,
    plan,
    initialRows: step === 'none' ? initialTreatmentRows(band) : [],
    icsDoses: plan && plan.options.some((o) => o.ics) ? icsDoseTable(band) : null,
    checks: action && action !== 'stay' && action !== 'step-down' ? stepUpChecks(band) : null,
    refer: referral(inp, level),
    actionPlan: actionPlan(band, reliever, step),
    notes,
    disclaimer: DISCLAIMER,
    source: SOURCES[band],
  };
}

/** How far through the form: the parts answered, out of the parts there are. */
export function progress(input) {
  if (!input || !bandOf(input.band)) return { done: 0, total: 4 };
  const band = input.band;
  const reliever = band === 'u5' ? 'saba' : input.reliever;
  const control = assessControl(band, input.control, reliever);
  let done = 1;
  if (control.level) done++;
  if (input.step != null && (band === 'u5' || input.reliever)) done++;
  if (input.adherence != null && input.technique != null) done++;
  return { done, total: 4 };
}

// ── Acute exacerbation ───────────────────────────────────────────────────
// 6 and over: SG Figure 9 (p.36). 5 and under: Report Box 12-1 (p.217) and
// Box 12-3 (p.219). Mild needs all mild features, severe any one severe
// feature, so the severity is the worst feature found.

const SEVERITY = ['mild', 'moderate', 'severe', 'life-threatening'];
export const SEVERITY_LABELS = {
  mild: { id: 'mild', label: 'Mild', tone: 'good' },
  moderate: { id: 'moderate', label: 'Moderate', tone: 'warn' },
  severe: { id: 'severe', label: 'Severe', tone: 'bad' },
  'life-threatening': { id: 'life-threatening', label: 'Life-threatening', tone: 'critical' },
};

const FINDINGS = {
  older: [
    { id: 'speech', label: 'Talking', options: [['sentences', 'Sentences', 'mild'], ['phrases', 'Phrases; prefers sitting', 'moderate'], ['words', 'Words only, or cannot speak, drink or lie down', 'severe']] },
    { id: 'alertness', label: 'Alertness', options: [['calm', 'Alert, not agitated', 'mild'], ['agitated', 'Agitated', 'severe'], ['drowsy', 'Drowsy, confused or cyanosed', 'life-threatening']] },
    { id: 'rr', label: 'Respiratory rate', options: [['normal', 'Normal or mildly up', 'mild'], ['up', 'Up, 30/min or less', 'moderate'], ['high', 'Over 30/min', 'severe']] },
    { id: 'spo2', label: 'SpO₂ on room air', options: [['94', '94% or more', 'mild'], ['92', '92–93%', 'moderate'], ['low', 'Under 92%', 'severe']] },
    { id: 'accessory', label: 'Accessory muscles', options: [['none', 'None or mild', 'mild'], ['yes', 'In use', 'moderate']] },
    { id: 'chest', label: 'Air entry', options: [['normal', 'Normal', 'mild'], ['decreased', 'Decreased, expiratory wheeze', 'moderate'], ['silent', 'Silent or quiet chest', 'severe']] },
  ],
  u5: [
    { id: 'speech', label: 'Talking', note: 'Judge against the child’s age and usual ability.', options: [['sentences', 'Sentences', 'mild'], ['phrases', 'Phrases', 'moderate'], ['words', 'Words, or cannot speak or drink', 'severe']] },
    { id: 'alertness', label: 'Alertness', options: [['normal', 'Alert', 'mild'], ['drowsy', 'Drowsy, confused or cyanosed', 'life-threatening']] },
    { id: 'rr', label: 'Respiratory rate', note: 'Normal: under 50/min at 2–12 months, under 40/min at 1–5 years.', options: [['normal', 'Normal', 'mild'], ['up', 'Up, 40/min or less', 'moderate'], ['high', 'Over 40/min', 'severe']] },
    { id: 'spo2', label: 'SpO₂ on room air', options: [['94', '94% or more', 'mild'], ['92', '92–93%', 'moderate'], ['low', 'Under 92%', 'severe']] },
    { id: 'accessory', label: 'Accessory muscles', options: [['none', 'None', 'mild'], ['some', 'Some', 'moderate'], ['marked', 'Marked, scalene retractions', 'severe']] },
    { id: 'chest', label: 'Air entry', options: [['normal', 'Normal or mildly less at the bases', 'mild'], ['decreased', 'Decreased', 'moderate'], ['silent', 'Silent chest or only inspiratory wheeze', 'severe']] },
  ],
};

export function exacerbationFindings(band) {
  return band === 'u5' ? FINDINGS.u5 : FINDINGS.older;
}

const FIRST_STEPS = {
  u5: {
    mild: [
      'Salbutamol 100 mcg/puff: 4 separate puffs by pMDI and spacer (face mask if needed), 5–6 breaths per puff, shaking before each puff.',
      'Reassess; if needed repeat once after 30–60 minutes.',
      'Discharge needs all the mild features; follow up in 1–3 days and again in 2–3 months.',
    ],
    moderate: [
      'Salbutamol 4 puffs by pMDI and spacer (or 2.5 mg nebulized), up to 3 times, 20–30 minutes apart.',
      'Ipratropium 20 mcg/puff, 4 puffs with each set of salbutamol, up to 3 times.',
      'Oxygen to keep SpO₂ at 92% or more.',
      'Oral prednisolone 1–2 mg/kg (max 20 mg under 2 years, 30 mg at 2–5 years) for 3–5 days, or dexamethasone 0.3–0.6 mg/kg (max 12 mg) for 1–2 days.',
      'Reassess at 1 hour or earlier; transfer if worse or not improving.',
    ],
    severe: [
      'Arrange immediate transfer to hospital and start treatment now.',
      'If there are features of anaphylaxis, give IM epinephrine first.',
      'Salbutamol 4–6 puffs by pMDI and spacer (or 2.5 mg nebulized) every 20 minutes, with ipratropium 4 puffs each time, up to 3 times.',
      'Oxygen if SpO₂ under 92%, target 92% or more.',
      'Systemic corticosteroids: prednisolone 1–2 mg/kg (max 20 mg under 2 years, 30 mg at 2–5 years), dexamethasone 0.3–0.6 mg/kg (max 12 mg), or IV methylprednisolone 1 mg/kg 6-hourly on day 1.',
      'In the ED, consider IV magnesium sulfate 40–50 mg/kg (max 2 g) for children 2 years and over.',
    ],
    'life-threatening': [
      'Start salbutamol, ipratropium, oxygen and systemic corticosteroids immediately.',
      'Call for help from paediatric intensive care or anaesthesia.',
      'If there are features of anaphylaxis, give IM epinephrine first.',
    ],
    source: 'Report Box 12-1 (p.217), Box 12-3 (p.219), Box 12-4 and pp.220–224',
  },
  older: {
    mild: [
      'Salbutamol 100 mcg/puff: 4 puffs by pMDI and spacer, one puff at a time.',
      'Reassess; if needed repeat once after 30–60 minutes.',
      'Before discharge: start or increase ICS-containing treatment, check technique, give an interim action plan; follow up within 2–5 days for children and 2–7 days for adults.',
    ],
    moderate: [
      'Salbutamol 4–6 puffs by pMDI and spacer (or 2.5 mg nebulized), up to 3 times, 20–30 minutes apart.',
      'Ipratropium, if needed and available: 4 puffs with the salbutamol, up to 3 times.',
      'Controlled oxygen if needed, target SpO₂ 92–95%.',
      'Start oral corticosteroids (dose below).',
      'Review at 1 hour or earlier; transfer if worsening or not improving.',
    ],
    severe: [
      'Arrange transfer to an acute care facility and start treatment now.',
      'If there are features of anaphylaxis, give epinephrine first.',
      'Salbutamol 6–10 puffs by pMDI and spacer (or 5 mg nebulized), repeated every 20–30 minutes as needed.',
      'Ipratropium 4 puffs each time salbutamol is given, up to 3 times.',
      'Oxygen to a target SpO₂ of 92–95%; systemic corticosteroids (dose below); monitor continuously.',
    ],
    'life-threatening': [
      'Transfer to intensive care: drowsy, confused, cyanosed or a silent chest.',
      'Give inhaled SABA, ipratropium, oxygen and systemic corticosteroids at once.',
      'If there are features of anaphylaxis, give epinephrine first.',
    ],
    source: 'SG Figure 9 (p.36), pp.35–37',
  },
};

const OCS = {
  '6-11': 'Prednisolone 1–2 mg/kg/day, max 40 mg, for 3–5 days; or dexamethasone 0.3–0.6 mg/kg (max 12 mg) for 1–2 days (Report pp.174, 183).',
  '12+': 'Prednisolone 40–50 mg/day for 5–7 days for adolescents and adults (Report p.174).',
};

/**
 * The severity of an acute exacerbation from the findings ({ speech: 'phrases', … }).
 * Severity null until every finding is in, unless one already makes it
 * severe or life-threatening (any one is enough).
 */
export function assessExacerbation(band, findings) {
  if (!bandOf(band)) return null;
  const list = exacerbationFindings(band);
  const f = findings || {};
  let worst = -1;
  let answered = 0;
  const drivers = [];
  for (const item of list) {
    const opt = item.options.find((o) => o[0] === f[item.id]);
    if (!opt) continue;
    answered++;
    const rank = SEVERITY.indexOf(opt[2]);
    if (rank > worst) { worst = rank; drivers.length = 0; }
    if (rank === worst && rank > 0) drivers.push(item.label + ': ' + opt[1]);
  }
  const complete = answered === list.length;
  const severity = worst >= 2 || (complete && worst >= 0) ? SEVERITY[worst] : null;
  const key = band === 'u5' ? 'u5' : 'older';
  const steps = severity ? FIRST_STEPS[key][severity].slice() : [];
  if (severity && band !== 'u5' && severity !== 'mild') steps.push('Oral corticosteroid: ' + OCS[band]);
  if (severity && band === '12+' && severity === 'mild') steps.unshift('Or budesonide-formoterol 160/4.5 mcg, 2 puffs, in place of salbutamol (SG Figure 9).');
  if (severity && band !== 'u5') steps.push('Do not routinely take a chest X-ray or blood gases or give antibiotics, and do not use sedatives (SG p.35).');
  if (severity && band === '12+' && severity !== 'life-threatening') steps.push('After the exacerbation: preferably ICS-formoterol MART (Track 1, Step 4) (SG pp.35, 37).');
  const recorded = {};
  for (const item of list) {
    const opt = item.options.find((o) => o[0] === f[item.id]);
    if (opt) recorded[item.id] = opt[1];
  }
  return {
    severity,
    findings: recorded,
    label: severity ? SEVERITY_LABELS[severity].label : null,
    tone: severity ? SEVERITY_LABELS[severity].tone : null,
    answered,
    total: list.length,
    drivers,
    steps,
    source: FIRST_STEPS[key].source,
    disclaimer: DISCLAIMER,
  };
}

// ── The clinical summary for copy and print ──────────────────────────────
// Built only from the boxes ticked and the rules above: no free text, no AI.
// summarySections gives the structure (the print sheet draws it); summaryText
// writes the same thing as plain text.

const yesNoWord = (v, yes, no) => (v === true ? yes : v === false ? no : 'not checked');

/**
 * The summary of a control review (and, optionally, an exacerbation):
 * { title, date, sections: [{ title, lines: [{ text, item? }] }], footer: [...] }.
 * `date` (a Date) is printed when given.
 */
export function summarySections(result, exacerbation, date) {
  if (!result) return null;
  const band = bandOf(result.band);
  const sections = [];
  const add = (title, lines) => { const l = lines.filter(Boolean); if (l.length) sections.push({ title, lines: l }); };
  const item = (text) => ({ text, item: true });
  const line = (text) => ({ text });
  const a = result.answers || { control: [], comorbidities: [] };

  add('Symptom control, past 4 weeks', [
    line(result.control.level ? result.control.label + ' (' + result.control.yes + ' of ' + result.control.total + ' answered yes)' : 'Not assessed: ' + result.control.answered + ' of ' + result.control.total + ' questions answered'),
  ].concat(a.control.map((q) => item(q.text + ' ' + (q.counted ? (q.answer === true ? 'Yes' : q.answer === false ? 'No' : 'Not answered') : 'Not counted (ICS-formoterol reliever)'))))
    .concat(a.stable != null ? [item('Well controlled for the last 2–3 months? ' + (a.stable ? 'Yes' : 'No'))] : []));

  add('Risk factors', result.risk.exacerbation.length || result.risk.airflow.length
    ? result.risk.exacerbation.map((r) => item(r.text + ' (exacerbations)')).concat(result.risk.airflow.map((r) => item(r.text + ' (persistent airflow limitation)')))
    : [line('None ticked')]);

  add('Current treatment', [
    a.reliever ? item('Reliever: ' + a.reliever) : null,
    item('Step: ' + (a.stepLabel || 'not given') + (result.track ? ' (GINA Track ' + result.track + ')' : '')),
    item('Inhaler technique: ' + yesNoWord(a.technique, 'correct', 'errors seen')),
    item('Adherence: ' + yesNoWord(a.adherence, 'good', 'poor')),
    item('Comorbidities: ' + (a.comorbidities.length ? a.comorbidities.join('; ') : 'none ticked')),
  ]);

  if (result.action) {
    add('GINA suggests', [line(result.action.label + (result.plan ? ' → ' + result.plan.label : ''))]
      .concat(result.action.reasons.map(item))
      .concat(result.plan ? result.plan.options.map((o) => item((o.preferred ? 'Preferred: ' : 'Or: ') + o.text + (o.dose ? '. ' + o.dose : ''))) : [])
      .concat(result.plan && result.plan.note ? [item(result.plan.note)] : [])
      .concat(result.notes.map(item)));
  } else {
    add('GINA suggests', [line('Not enough answered for a suggestion.')]);
  }
  if (result.checks) add('Before stepping up', result.checks.items.map(item));
  add('Referral', result.refer.now ? result.refer.reasons.map(item) : [line('Nothing in the answers calls for referral now.')]);
  add('Action plan', result.actionPlan.items.map(item));
  if (exacerbation && exacerbation.severity) {
    add('Acute exacerbation', [line(exacerbation.label + (exacerbation.drivers.length ? ': ' + exacerbation.drivers.join('; ') : ''))].concat(exacerbation.steps.map(item)));
  }
  return {
    title: 'Asthma assessment (GINA 2026), ' + band.label,
    date: date ? date.toLocaleString() : null,
    sections,
    footer: [result.disclaimer, 'Made by rules from the boxes ticked; nothing was saved or sent.', 'Source: ' + result.source],
  };
}

/** The acute-exacerbation mode's summary, in the same shape. */
export function acuteSummarySections(band, exacerbation, date) {
  const b = bandOf(band);
  if (!b || !exacerbation) return null;
  const list = exacerbationFindings(band);
  const sections = [{
    title: 'Findings',
    lines: list.map((f) => ({ text: f.label + ': ' + (exacerbation.findings && exacerbation.findings[f.id] ? exacerbation.findings[f.id] : 'not recorded'), item: true })),
  }, {
    title: 'Severity',
    lines: [{ text: exacerbation.severity ? exacerbation.label + (exacerbation.drivers.length ? ': ' + exacerbation.drivers.join('; ') : '') : 'Not yet assessed (' + exacerbation.answered + ' of ' + exacerbation.total + ' findings)' }],
  }];
  if (exacerbation.steps.length) sections.push({ title: 'First steps', lines: exacerbation.steps.map((t) => ({ text: t, item: true })) });
  return {
    title: 'Acute asthma exacerbation (GINA 2026), ' + b.label,
    date: date ? date.toLocaleString() : null,
    sections,
    footer: [exacerbation.disclaimer, 'Made by rules from the boxes ticked; nothing was saved or sent.', 'Source: ' + exacerbation.source],
  };
}

/** A summary (from summarySections or acuteSummarySections) as plain text. */
export function sectionsText(summary) {
  if (!summary) return '';
  const out = [summary.title];
  if (summary.date) out.push(summary.date);
  for (const sec of summary.sections) {
    out.push('', sec.title.toUpperCase());
    for (const l of sec.lines) out.push((l.item ? '- ' : '') + l.text);
  }
  out.push('');
  return out.concat(summary.footer).join('\n');
}

export function summaryText(result, exacerbation, date) {
  return sectionsText(summarySections(result, exacerbation, date));
}

export function acuteSummaryText(band, exacerbation, date) {
  return sectionsText(acuteSummarySections(band, exacerbation, date));
}
