// ============================================================
// calc-math.js — Pure, side-effect-free dose / score math.
// Dual-exported: browser (window._PED_MATH) + Node (module.exports).
// Keep this file free of DOM references so it can be unit-tested
// under Node with `node --test test/`.
// ============================================================
(function() {
  function roundTo(v, places) { var m = Math.pow(10, places); return Math.round(v * m) / m; }

  // ── Age → Weight ────────────────────────────────────────────
  // APLS (Luscombe & Owens 2007 / APLS-UK 2016) and Best Guess (Tinning &
  // Acworth 2007), from 1 year by age in completed years, as their bands are
  // written (APLS 1-5 and 6-12 years; Best Guess 1-4 and 5-14 years): the
  // estimate steps at a birthday instead of jumping 4 kg just after the 5th.
  // The weight given is APLS to 12 years, as Bedside shows by default, and
  // Best Guess from 13, past the end of the APLS bands.
  function estimateWeightFromAgeMonths(months) {
    if (months == null || isNaN(months) || months < 0) return null;
    var years = Math.floor(months / 12);
    var apls, bg;
    if (months < 12) {
      apls = 0.5 * months + 4;
      bg = (months + 9) / 2;
    } else {
      apls = years <= 5 ? 2 * years + 8 : years <= 12 ? 3 * years + 7 : null;
      bg = years <= 4 ? 2 * (years + 5) : 4 * years;
    }
    var bandLabel = months < 12 ? 'APLS 0-12 mo' : years <= 5 ? 'APLS 1-5 yr' : years <= 12 ? 'APLS 6-12 yr' : 'Best Guess 5-14 yr';
    return {
      weight: Math.max(0.3, roundTo(apls != null ? apls : bg, 1)),
      formulaLabel: bandLabel,
      all: { apls: apls != null ? roundTo(apls, 1) : null, bestGuess: roundTo(bg, 1) }
    };
  }

  // ── Parkland fluid resuscitation (burn) ─────────────────────
  // 4 mL × weight(kg) × %TBSA over 24 h; half in first 8 h. Rounded the way
  // Bedside's Burns section rounds it: the total first, then the second half
  // is what is left, so the two halves always add up to the total.
  function parkland(weightKg, tbsaPct) {
    if (!weightKg || weightKg <= 0 || !tbsaPct || tbsaPct <= 0) return null;
    var total = Math.round(4 * weightKg * tbsaPct);
    var first8 = Math.round(total / 2);
    var next16 = total - first8;
    return {
      totalMl: total,
      first8Ml: first8,
      next16Ml: next16,
      rateFirst8: Math.round(first8 / 8),
      rateNext16: Math.round(next16 / 16)
    };
  }

  // ── Maintenance fluids (Holliday-Segar 4-2-1 rule) ─────────
  function maintenance421(weightKg) {
    if (!weightKg || weightKg <= 0) return null;
    if (weightKg <= 10) return Math.round(weightKg * 4);
    if (weightKg <= 20) return Math.round(40 + (weightKg - 10) * 2);
    return Math.round(60 + (weightKg - 20));
  }

  // ── PRAM score (asthma, 0-12) ───────────────────────────────
  function pramScore(spo2, retractions, scalene, airEntry, wheeze) {
    var total = [spo2, retractions, scalene, airEntry, wheeze]
      .reduce(function(s, v) { return s + (parseInt(v, 10) || 0); }, 0);
    var severity = total <= 3 ? 'Mild' : total <= 7 ? 'Moderate' : 'Severe';
    return { total: total, severity: severity };
  }

  // ── Westley croup score (0-17) ──────────────────────────────
  function westleyScore(conscious, cyanosis, stridor, airEntry, retractions) {
    var total = [conscious, cyanosis, stridor, airEntry, retractions]
      .reduce(function(s, v) { return s + (parseInt(v, 10) || 0); }, 0);
    var severity;
    if (total <= 2) severity = 'Mild';
    else if (total <= 5) severity = 'Moderate';
    else if (total <= 11) severity = 'Severe';
    else severity = 'Impending respiratory failure';
    return { total: total, severity: severity };
  }

  // ── Epinephrine: anaphylaxis IM vs arrest IV ────────────────
  // IMPORTANT: different concentrations (1:1,000 vs 1:10,000).
  function epiAnaphylaxisIM(weightKg) {
    if (!weightKg || weightKg <= 0) return null;
    var mg = Math.min(weightKg * 0.01, 0.5);
    return { doseMg: roundTo(mg, 2), volumeMl_1in1000: roundTo(mg, 2) };
  }
  function epiArrestIV(weightKg) {
    if (!weightKg || weightKg <= 0) return null;
    var mg = Math.min(weightKg * 0.01, 1);
    // The volume worked from the weight (0.1 mL/kg), as Bedside works it:
    // from the mg it came out 0.01 mL different at some weights (2.05 kg).
    return { doseMg: roundTo(mg, 2), volumeMl_1in10000: roundTo(Math.min(weightKg * 0.1, 10), 2) };
  }

  // ── NRP epinephrine (neonatal resus) ────────────────────────
  // IV/IO 0.01-0.03 mg/kg = 0.1-0.3 mL/kg of 1:10,000. The mg to 3 decimals:
  // at 2 a 0.4 kg baby's dose read "0-0.01 mg".
  function nrpEpiIV(weightKg) {
    if (!weightKg || weightKg <= 0) return null;
    return {
      lowMg: roundTo(weightKg * 0.01, 3),
      highMg: roundTo(weightKg * 0.03, 3),
      lowMl: roundTo(weightKg * 0.1, 2),
      highMl: roundTo(weightKg * 0.3, 2)
    };
  }

  // NRP epinephrine down the ETT while IV access is placed: 0.05-0.1 mg/kg
  // of 1:10,000 (0.1 mg/mL), i.e. 0.5-1 mL/kg.
  function nrpEpiET(weightKg) {
    if (!weightKg || weightKg <= 0) return null;
    return {
      lowMg: roundTo(weightKg * 0.05, 3),
      highMg: roundTo(weightKg * 0.1, 3),
      lowMl: roundTo(weightKg * 0.5, 2),
      highMl: roundTo(weightKg * 1, 2)
    };
  }

  // ── RSI drug doses (selected) ───────────────────────────────
  // To 2 decimals, as every Bedside dose is, so Bedside's Airway section and
  // the phone app's quick calculators show the same number.
  function rsiKetamine(weightKg) {
    if (!weightKg) return null;
    return { lowMg: Math.min(roundTo(weightKg * 1.5, 2), 150) };
  }
  function rsiRocuronium(weightKg) {
    if (!weightKg) return null;
    return { mg: Math.min(roundTo(weightKg * 1.2, 2), 100) };
  }
  function rsiSuccinylcholine(weightKg) {
    if (!weightKg) return null;
    var perKg = weightKg < 10 ? 2 : 1.5;
    return { mg: Math.min(roundTo(weightKg * perKg, 2), 150), perKg: perKg };
  }

  // ── Minimum acceptable systolic BP (PALS) ───────────────────
  // Below 60 mmHg in term neonates (0-28 days), 70 from 1 to 12 months,
  // 70 + 2 × age in years from 1 to 10 years, 90 after. The age is in
  // completed years, as the rule is written: 1 year 1 month gives 72, not
  // 72.17.
  function minSBP(years) {
    if (years == null || isNaN(years) || years < 0) return null;
    if (years < 28 / 365.25) return 60;
    if (years < 1) return 70;
    if (years > 10) return 90;
    return 70 + 2 * Math.floor(years);
  }

  // ── ETT (endotracheal tube) sizing by age ───────────────────
  // PALS: under 1 year 3.5 mm uncuffed or 3.0 mm cuffed; from 1 to 2 years
  // 4.0 mm uncuffed or 3.5 mm cuffed; from 2 years (age/4) + 4 uncuffed and
  // (age/4) + 3.5 cuffed, each to the nearest half size. The depth at the
  // lip is 3 × the size of the tube used, for each tube; in the first 28
  // days, NRP's 8.5 cm for a term newborn (NRP 8th ed., Table 5-4: 38-40
  // weeks), as 3 × size would reach too deep. Bedside's Airway section uses
  // this too, so the app and the web agree.
  function ettSize(ageYears) {
    if (ageYears == null || isNaN(ageYears) || ageYears < 0) return null;
    var half = function(v) { return Math.round(v * 2) / 2; };
    var uncuffed = ageYears < 1 ? 3.5 : ageYears < 2 ? 4 : half(ageYears / 4 + 4);
    var cuffed = ageYears < 1 ? 3 : ageYears < 2 ? 3.5 : half(ageYears / 4 + 3.5);
    var newborn = ageYears < 28 / 365.25;
    return {
      uncuffedMm: uncuffed,
      cuffedMm: cuffed,
      depthUncuffedCm: newborn ? 8.5 : roundTo(uncuffed * 3, 1),
      depthCuffedCm: newborn ? 8.5 : roundTo(cuffed * 3, 1)
    };
  }

  var API = {
    estimateWeightFromAgeMonths: estimateWeightFromAgeMonths,
    parkland: parkland,
    maintenance421: maintenance421,
    pramScore: pramScore,
    westleyScore: westleyScore,
    epiAnaphylaxisIM: epiAnaphylaxisIM,
    epiArrestIV: epiArrestIV,
    nrpEpiIV: nrpEpiIV,
    nrpEpiET: nrpEpiET,
    rsiKetamine: rsiKetamine,
    rsiRocuronium: rsiRocuronium,
    rsiSuccinylcholine: rsiSuccinylcholine,
    minSBP: minSBP,
    ettSize: ettSize
  };

  if (typeof window !== 'undefined') window._PED_MATH = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
