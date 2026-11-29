var growthCache = null;

export function loadGrowthLmsData() {
  if (growthCache) return Promise.resolve(growthCache);
  return fetch('/data/calculators/growth-lms.json', { credentials: 'same-origin' })
    .then(function(response) {
      if (!response.ok) throw new Error('Failed to load growth LMS data');
      return response.json();
    })
    .then(function(data) {
      growthCache = data.lms || {};
      return growthCache;
    });
}

export function interpolateLMS(lmsTable, val) {
  var keys = Object.keys(lmsTable).map(Number).sort(function(a,b){return a-b;});
  if (val <= keys[0]) return lmsTable[keys[0]];
  if (val >= keys[keys.length-1]) return lmsTable[keys[keys.length-1]];
  for (var i = 0; i < keys.length - 1; i++) {
    if (val >= keys[i] && val <= keys[i+1]) {
      var t = (val - keys[i]) / (keys[i+1] - keys[i]);
      var a = lmsTable[keys[i]], b = lmsTable[keys[i+1]];
      return { L: a.L + t*(b.L-a.L), M: a.M + t*(b.M-a.M), S: a.S + t*(b.S-a.S) };
    }
  }
  return lmsTable[keys[0]];
}

export function normalCDF(z) {
  var a1=0.254829592, a2=-0.284496736, a3=1.421413741, a4=-1.453152027, a5=1.061405429, p=0.3275911;
  var sign = z < 0 ? -1 : 1;
  z = Math.abs(z) / Math.sqrt(2);
  var t = 1 / (1 + p * z);
  var y = 1 - (((((a5*t+a4)*t)+a3)*t+a2)*t+a1)*t*Math.exp(-z*z);
  return 0.5 * (1 + sign * y);
}

export function valueFromLMS(L, M, S, z) {
  if (Math.abs(L) < 0.001) return M * Math.exp(S * z);
  return M * Math.pow(1 + L * S * z, 1 / L);
}

export function calcZFromLMS(value, L, M, S) {
  if (Math.abs(L) < 0.001) return Math.log(value / M) / S;
  return (Math.pow(value / M, L) - 1) / (L * S);
}

// WHO by the day for the first 13 weeks, where its curves bend most (weight
// falls and recovers); by the month after.
var WHO_DAILY_DAYS = 91;

/** CDC's ages (https://www.cdc.gov/growthcharts/percentile_data_files.htm):
 * a whole number of months is read at its half-month point (36 months: the
 * 36.5 row, for 36.0 up to 37.0); an age with days in it, as it is. */
export function cdcAgemos(months) {
  return Number.isInteger(months) ? months + 0.5 : months;
}

/** A WHO row at an age in months: by the day in the first 13 weeks, by the month after. */
export function whoLMS(monthly, daily, months) {
  var day = months * 30.4375;
  if (daily && day <= WHO_DAILY_DAYS) return interpolateLMS(daily, day);
  return interpolateLMS(monthly, months);
}

/** WHO's z for a weight beyond 3 SD (WHO Anthro's restricted z, as CDC's
 * cdcanthro gives it for weight-for-age and weight-for-length): counted in
 * the distance from 2 to 3 SD, as the LMS curve stretches out there. */
export function whoWeightZ(value, lms) {
  var z = calcZFromLMS(value, lms.L, lms.M, lms.S);
  if (z > 3) {
    var up3 = valueFromLMS(lms.L, lms.M, lms.S, 3), up2 = valueFromLMS(lms.L, lms.M, lms.S, 2);
    return 3 + (value - up3) / (up3 - up2);
  }
  if (z < -3) {
    var down3 = valueFromLMS(lms.L, lms.M, lms.S, -3), down2 = valueFromLMS(lms.L, lms.M, lms.S, -2);
    return -3 + (value - down3) / (down2 - down3);
  }
  return z;
}

/** Weight, length/height or head circumference for age ('wfa', 'lfa',
 * 'hcfa'): WHO from birth to 2 years and CDC from 2, as CDC advises; head
 * circumference WHO to 5 years. */
export function growthForAge(tables, kind, sex, months, value) {
  var cdc = kind !== 'hcfa' && months >= 24;
  var lms;
  if (kind === 'wfa') lms = cdc ? interpolateLMS(tables.cdcWfaLMS[sex], cdcAgemos(months)) : whoLMS(tables.wfaLMS[sex], tables.wfaDaily && tables.wfaDaily[sex], months);
  else if (kind === 'lfa') lms = cdc ? interpolateLMS(tables.cdcLfaLMS[sex], cdcAgemos(months)) : whoLMS(tables.lfaLMS[sex], tables.lfaDaily && tables.lfaDaily[sex], months);
  else lms = whoLMS(tables.hcfaLMS[sex], tables.hcfaDaily && tables.hcfaDaily[sex], months);
  var z = kind === 'wfa' && !cdc ? whoWeightZ(value, lms) : calcZFromLMS(value, lms.L, lms.M, lms.S);
  return { source: cdc ? 'CDC' : 'WHO', lms: lms, z: z, percentile: normalCDF(z) * 100 };
}

/** What the weight-for-length tab measures: WHO weight-for-length (45-110
 * cm) under 2 years, the age being optional; BMI for age from 2 years, as
 * CDC advises; nothing outside 45-110 cm under 2. */
export function weightForLengthUse(months, ageGiven, lengthCm) {
  if (ageGiven && months >= 24) return 'bmi';
  return lengthCm >= 45 && lengthCm <= 110 ? 'wfl' : 'out-of-range';
}

export function weightForLength(tables, sex, lengthCm, weightKg) {
  var lms = interpolateLMS(tables.wflLMS[sex], lengthCm);
  var z = whoWeightZ(weightKg, lms);
  return { source: 'WHO', lms: lms, z: z, percentile: normalCDF(z) * 100 };
}

/** A WHO table for the chart: the day rows, at their age in months, for the
 * first 13 weeks, then the month rows. */
export function whoChartTable(monthly, daily) {
  if (!daily) return monthly;
  var out = {};
  Object.keys(daily).forEach(function(d) { out[String(Math.round(Number(d) / 30.4375 * 10000) / 10000)] = daily[d]; });
  Object.keys(monthly).forEach(function(m) { if (Number(m) * 30.4375 > WHO_DAILY_DAYS + 1) out[m] = monthly[m]; });
  return out;
}

export function calculateLmsPercentile(lmsTable, x, value) {
  var lms = interpolateLMS(lmsTable, x);
  var z = calcZFromLMS(value, lms.L, lms.M, lms.S);
  return { lms: lms, z: z, percentile: normalCDF(z) * 100 };
}

export function calcMidParentalHeight(motherHt, fatherHt, sex) {
  if (!motherHt || !fatherHt) return null;
  var mph = sex === 'male' ? (motherHt + fatherHt + 13) / 2 : (motherHt + fatherHt - 13) / 2;
  return { target: mph, low: mph - 8.5, high: mph + 8.5 };
}

export function renderGrowthResult(label, value, unit, z, percentile) {
  var pctl = (Math.round(percentile * 100) / 100).toFixed(2);
  var cl;
  if (pctl >= 95 || pctl <= 5) cl = { color: '#f59e0b', bg: '#fef3c7', text: pctl <= 5 ? 'Below 5th percentile' : 'Above 95th percentile' };
  else if (pctl >= 85 || pctl <= 15) cl = { color: '#f97316', bg: '#ffedd5', text: pctl + 'th percentile' };
  else cl = { color: '#10b981', bg: '#d1fae5', text: pctl + 'th percentile' };

  return '<div class="calc-result-header" style="background:' + cl.bg + ';border-color:' + cl.color + ';">' +
    '<div style="font-size:18px;font-weight:700;color:' + cl.color + ';">' + cl.text + '</div>' +
    '<div style="font-size:13px;color:var(--g600);margin-top:4px;">' + label + ': ' + value + ' ' + unit + '</div>' +
  '</div>' +
  '<div class="calc-result-grid">' +
    '<div class="calc-result-item"><div class="calc-result-label">Percentile</div><div class="calc-result-value">' + pctl + '<span style="font-size:12px;">th</span></div></div>' +
    '<div class="calc-result-item"><div class="calc-result-label">Z-Score</div><div class="calc-result-value" style="font-size:16px;">' + z.toFixed(2) + '</div></div>' +
  '</div>';
}
