var bmiCache = null;

export function loadBmiLmsData() {
  if (bmiCache) return Promise.resolve(bmiCache);
  return fetch('/data/calculators/bmi-lms.json', { credentials: 'same-origin' })
    .then(function(response) {
      if (!response.ok) throw new Error('Failed to load BMI LMS data');
      return response.json();
    })
    .then(function(data) {
      bmiCache = data.lms || {};
      return bmiCache;
    });
}

// A row of the table at val, between the two rows around it: every value a
// row holds (L, M, S, and the 2022 sigma and P95).
export function interpolateLMS(lmsTable, val) {
  var keys = Object.keys(lmsTable).map(Number).sort(function(a,b){return a-b;});
  if (val <= keys[0]) return lmsTable[keys[0]];
  if (val >= keys[keys.length-1]) return lmsTable[keys[keys.length-1]];
  for (var i = 0; i < keys.length - 1; i++) {
    if (val >= keys[i] && val <= keys[i+1]) {
      var t = (val - keys[i]) / (keys[i+1] - keys[i]);
      var a = lmsTable[keys[i]], b = lmsTable[keys[i+1]], row = {};
      Object.keys(a).forEach(function(f) { row[f] = a[f] + t * (b[f] - a[f]); });
      return row;
    }
  }
  return lmsTable[keys[0]];
}

function normalCDF(z) {
  var a1=0.254829592, a2=-0.284496736, a3=1.421413741, a4=-1.453152027, a5=1.061405429, p=0.3275911;
  var sign = z < 0 ? -1 : 1;
  z = Math.abs(z) / Math.sqrt(2);
  var t = 1 / (1 + p * z);
  var y = 1 - (((((a5*t+a4)*t)+a3)*t+a2)*t+a1)*t*Math.exp(-z*z);
  return 0.5 * (1 + sign * y);
}

// The standard normal quantile, Φ⁻¹(p): Wichura's algorithm AS241 (PPND16).
export function inverseNormalCDF(p) {
  var q = p - 0.5, r, v;
  if (Math.abs(q) <= 0.425) {
    r = 0.180625 - q * q;
    return q * (((((((2509.0809287301226727 * r + 33430.575583588128105) * r + 67265.770927008700853) * r + 45921.953931549871457) * r
      + 13731.693765509461125) * r + 1971.5909503065514427) * r + 133.14166789178437745) * r + 3.387132872796366608)
      / (((((((5226.495278852545925 * r + 28729.085735721942674) * r + 39307.89580009271061) * r + 21213.794301586595867) * r
      + 5394.1960214247511077) * r + 687.1870074920579083) * r + 42.313330701600911252) * r + 1);
  }
  r = Math.sqrt(-Math.log(q < 0 ? p : 1 - p));
  if (r <= 5) {
    r -= 1.6;
    v = (((((((7.7454501427834140764e-4 * r + 0.0227238449892691845833) * r + 0.24178072517745061177) * r + 1.27045825245236838258) * r
      + 3.64784832476320460504) * r + 5.7694972214606914055) * r + 4.6303378461565452959) * r + 1.42343711074968357734)
      / (((((((1.05075007164441684324e-9 * r + 5.475938084995344946e-4) * r + 0.0151986665636164571966) * r + 0.14810397642748007459) * r
      + 0.68976733498510000455) * r + 1.6763848301838038494) * r + 2.05319162663775882187) * r + 1);
  } else {
    r -= 5;
    v = (((((((2.01033439929228813265e-7 * r + 2.71155556874348757815e-5) * r + 0.0012426609473880784386) * r + 0.026532189526576123093) * r
      + 0.29656057182850489123) * r + 1.7848265399172913358) * r + 5.4637849111641143699) * r + 6.6579046435011037772)
      / (((((((2.04426310338993978564e-15 * r + 1.4215117583164458887e-7) * r + 1.8463183175100546818e-5) * r + 7.868691311456132591e-4) * r
      + 0.0148753612908506148525) * r + 0.13692988092273580531) * r + 0.59983220655588793769) * r + 1);
  }
  return q < 0 ? -v : v;
}

export function calcBMIPercentile(bmi, L, M, S) {
  var z;
  if (Math.abs(L) < 0.001) z = Math.log(bmi / M) / S;
  else z = (Math.pow(bmi / M, L) - 1) / (L * S);
  var p = normalCDF(z);
  return { z: z, percentile: Math.round(p * 10000) / 100 };
}

// CDC's extended BMI-for-age (2022), above the 95th percentile: percentile
// 90 + 10·Φ((BMI − P95)/sigma), and z = Φ⁻¹(percentile/100)
// (https://www.cdc.gov/growthcharts/extended-bmi-data-files.htm). A BMI so
// far above P95 that the percentile comes out as exactly 100 would have an
// infinite z (NaN here): its probability is held at the largest number below
// 1, a z of 8.21.
export function extendedBMIPercentile(bmi, P95, sigma) {
  var p = 90 + 10 * normalCDF((bmi - P95) / sigma);
  return { z: inverseNormalCDF(Math.min(p / 100, 1 - Number.EPSILON / 2)), percentile: Math.min(99.99, Math.round(p * 100) / 100) };
}

// The BMI at a percentile, as CDC draws it: the LMS curves up to the 95th,
// P95 + sigma·Φ⁻¹((p − 90)/10) above it.
export function bmiAtPercentile(row, p) {
  if (p > 95 && row.P95 != null && row.sigma != null) return row.P95 + row.sigma * inverseNormalCDF((p - 90) / 10);
  return valueFromLMS(row.L, row.M, row.S, inverseNormalCDF(p / 100));
}

export function valueFromLMS(L, M, S, z) {
  if (Math.abs(L) < 0.001) return M * Math.exp(S * z);
  return M * Math.pow(1 + L * S * z, 1 / L);
}

// CDC's classes (https://www.cdc.gov/bmi/child-teen-calculator/bmi-categories.html):
// obesity at the 95th percentile or above; class 2 from 120% of the 95th or a
// BMI of 35, class 3 from 140% of the 95th or a BMI of 40.
export function classifyBMI(percentile, bmi, lms) {
  var bmi95 = lms.P95 != null ? lms.P95 : valueFromLMS(lms.L, lms.M, lms.S, 1.645);
  var pctOf95 = (bmi / bmi95) * 100;

  if (percentile >= 95) {
    if (pctOf95 >= 140 || bmi >= 40) return { text: 'Class 3 Severe Obesity', color: '#7f1d1d', bg: '#fecaca', pctOf95: pctOf95, bmi95: bmi95 };
    if (pctOf95 >= 120 || bmi >= 35) return { text: 'Class 2 Severe Obesity', color: '#dc2626', bg: '#fee2e2', pctOf95: pctOf95, bmi95: bmi95 };
    return { text: 'Obese (Class 1)', color: '#ef4444', bg: '#fee2e2', pctOf95: pctOf95, bmi95: bmi95 };
  }
  if (percentile >= 85) return { text: 'Overweight', color: '#f97316', bg: '#ffedd5', pctOf95: pctOf95, bmi95: bmi95 };
  if (percentile >= 5) return { text: 'Healthy Weight', color: '#10b981', bg: '#d1fae5', pctOf95: pctOf95, bmi95: bmi95 };
  return { text: 'Underweight', color: '#f59e0b', bg: '#fef3c7', pctOf95: pctOf95, bmi95: bmi95 };
}

export function calculateBMIAssessment(lmsData, sex, ageYears, weightKg, heightCm) {
  var bmi = weightKg / Math.pow(heightCm / 100, 2);
  var ageMonths = Math.round(ageYears * 12);
  if (ageMonths < 24) ageMonths = 24;
  if (ageMonths > 240) ageMonths = 240;
  var lms = interpolateLMS(lmsData[sex], ageMonths);
  // At or below the 95th, the CDC 2000 LMS curves; above it, CDC's 2022 extended method.
  var result = lms.P95 != null && lms.sigma != null && bmi > lms.P95
    ? extendedBMIPercentile(bmi, lms.P95, lms.sigma)
    : calcBMIPercentile(bmi, lms.L, lms.M, lms.S);
  var classification = classifyBMI(result.percentile, bmi, lms);
  return {
    ageMonths: ageMonths,
    bmi: bmi,
    z: result.z,
    percentile: result.percentile,
    lms: lms,
    classification: classification
  };
}
