#!/usr/bin/env node
// Copies the web's reference data and calculator math into the app, so the
// phone shows exactly what the website shows and works without a connection:
//
//   node mobile/scripts/sync-shared.js
//
// test/mobile-shared-data.test.js fails when a copy no longer matches the
// web's file — run this, check the app, and commit both.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repo = path.join(__dirname, '..', '..');
const mobile = path.join(__dirname, '..');
const app = path.join(mobile, 'src');

// [web file, copy under mobile/src]
const COPIES = [
  ['public/js/calc-math.js', 'shared/calc-math.js'],
  ['public/js/noteHistory.js', 'shared/noteHistory.js'],
  ['public/js/fenton.js', 'shared/fenton.js'],
  ['public/data/calculators/vitals.json', 'reference/vitals.json'],
  ['public/data/calculators/equipment.json', 'reference/equipment.json'],
  ['public/data/pe-guide.json', 'reference/pe-guide.json'],
  ['public/js/calculators/age.js', 'shared/calculators/age.js'],
  ['public/js/calculators/bilirubin.js', 'shared/calculators/bilirubin.js'],
  ['public/js/calculators/bmi.js', 'shared/calculators/bmi.js'],
  ['public/js/calculators/bp.js', 'shared/calculators/bp.js'],
  ['public/js/calculators/dosing.js', 'shared/calculators/dosing.js'],
  ['public/js/calculators/gcs.js', 'shared/calculators/gcs.js'],
  ['public/js/calculators/growth.js', 'shared/calculators/growth.js'],
  ['public/js/calculators/resus.js', 'shared/calculators/resus.js'],
  ['public/js/calculators/asthma.js', 'shared/calculators/asthma.js'],
  ['public/data/calculators/aap-bilirubin-thresholds.json', 'reference/aap-bilirubin-thresholds.json'],
  ['public/data/calculators/bhutani-zones.json', 'reference/bhutani-zones.json'],
  ['public/data/calculators/bmi-lms.json', 'reference/bmi-lms.json'],
  ['public/data/calculators/bp-reference.json', 'reference/bp-reference.json'],
  ['public/data/calculators/growth-lms.json', 'reference/growth-lms.json'],
  ['public/data/calculators/resus-meds.json', 'reference/resus-meds.json'],
  ['public/data/well-visit/schedule.json', 'reference/well-visit-schedule.json'],
  // The assistant's shared pieces (self-contained ES modules, no imports):
  // the chat list's date groups, the text a voice reads aloud, old clipped
  // chats, how a source is labelled, and the starter questions.
  ['public/js/assistant/chatGroups.js', 'shared/chatGroups.js'],
  ['public/js/assistant/speakable.js', 'shared/speakable.js'],
  ['public/js/assistant/legacy.js', 'shared/legacy.js'],
  ['public/js/assistant/sourceLabels.js', 'shared/sourceLabels.js'],
  ['public/js/assistant/data.js', 'shared/assistantData.js'],
  // How an answer is shown while it streams: only its finished markdown
  // (streamMarkdown.js), a word at a time at a steady pace (steadyReveal.js).
  ['public/js/assistant/streamMarkdown.js', 'shared/streamMarkdown.js'],
  ['public/js/assistant/steadyReveal.js', 'shared/steadyReveal.js'],
];

// [web file, copy under mobile/] — pictures the Bedside opens full screen.
// The web's nrp_pathway.png is a JPEG: browsers don't mind the name, but an
// Android build refuses a JPEG named .png, so the app's copy is named .jpg.
const ASSETS = [
  ['public/img/nrp_pathway.png', 'assets/bedside/nrp_pathway.jpg'],
  ['public/img/epilepsy_eiic_pathway.png', 'assets/bedside/epilepsy_eiic_pathway.png'],
];

const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

// The milestones are a browser script (a global, with trailing commas), not
// JSON: run it in a sandbox and keep the table it defines.
function milestones() {
  const sandbox = { window: {}, console: { log() {} } };
  vm.runInNewContext(read('public/js/milestonesData.js'), sandbox);
  return JSON.stringify(sandbox.window.MILESTONES_DATA_STATIC, null, 2) + '\n';
}

// The vaccine names the web's schedule pages show live inside wellVisit.js.
function vaccineNames() {
  const m = read('public/js/wellVisit.js').match(/var VACCINE_FULL_NAMES = (\{[\s\S]*?\});/);
  if (!m) throw new Error('VACCINE_FULL_NAMES not found in public/js/wellVisit.js');
  return JSON.stringify(vm.runInNewContext('(' + m[1] + ')'), null, 2) + '\n';
}

// A var's object or array literal, from its opening bracket to the one that
// balances it (brackets inside a quoted string don't count) — for a literal
// too nested for a "stop at the next `;`" regex, like SHADESS_DOMAINS.
function sliceLiteral(text, varName) {
  const start = text.indexOf('var ' + varName + ' =');
  if (start === -1) throw new Error(varName + ' not found');
  const open = text.slice(start).search(/[[{]/) + start;
  let depth = 0, quote = '';
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return text.slice(open, i + 1); }
  }
  throw new Error(varName + ": its brackets don't balance");
}
const literal = (text, varName) => vm.runInNewContext('(' + sliceLiteral(text, varName) + ')');

// The labels the By Visit panel shows for each screen, procedure, measurement
// and oral-health item, kept as one table alongside VACCINE_FULL_NAMES.
function wellVisitLabels() {
  const text = read('public/js/wellVisit.js');
  const table = {};
  for (const name of ['SCREEN_LABELS', 'PROC_LABELS', 'MEASURE_LABELS', 'ORAL_LABELS', 'SENSORY_LABELS']) table[name] = literal(text, name);
  return JSON.stringify(table, null, 2) + '\n';
}

// The eight SSHADESS domains (public/js/shadess.js): each domain's questions,
// icon and color, for the app's own SSHADESS form.
function shadessDomains() {
  return JSON.stringify(literal(read('public/js/shadess.js'), 'SHADESS_DOMAINS'), null, 2) + '\n';
}

// The milestone domains' icon and color (public/js/milestonesData.js),
// alongside the milestones themselves (milestones.json).
function milestoneDomains() {
  return JSON.stringify(literal(read('public/js/milestonesData.js'), 'DOMAIN_CONFIG'), null, 2) + '\n';
}

// ── The Bedside page ─────────────────────────────────────────────────────
// The web's own Bedside (its markup, section scripts, drug table and dose
// math) as one page the app shows in a web view, with the app's styling
// (bedside-app.css) and a small bridge (bedside-bridge.js) that opens one
// section, fills in the weight and hands picture taps to the app.

// An ES module from public/js/bedside as a plain script: imports dropped
// (the only one is the shared helpers, S, which shared.js leaves on window),
// exports made local, and its init() run.
function asScript(name, src) {
  const usesS = /^import\s*\{\s*S\s*\}/m.test(src);
  const body = src
    .replace(/^import\s[^;]*;[ \t]*$/gm, '')
    .replace(/^export\s+(?=(?:function|const|var|let)\b)/gm, '');
  if (/^\s*(import|export)\s/m.test(body)) throw new Error(name + ': an import or export the packer does not handle');
  return '// ' + name + '\n(function () {\n' + (usesS ? 'var S = window._EM;\n' : '') + body +
    "\nif (typeof init === 'function') init();\n})();\n";
}

// The section modules, in the order the web's bedside/index.js loads them.
// The picture viewer is the app's own.
function bedsideModules() {
  const index = read('public/js/bedside/index.js');
  const names = [...index.matchAll(/^import\s+(?:\*\s+as\s+\w+\s+from\s+)?'\.\/([\w-]+)\.js';/gm)].map((m) => m[1]);
  if (names.length < 10) throw new Error('could not read the module list in public/js/bedside/index.js');
  return names.filter((n) => n !== 'image-lightbox');
}

function inlineScript(code) {
  return '<script>\n' + code.replace(/<\/script/gi, '<\\/script') + '\n</script>\n';
}

function bedsidePage() {
  const tokens = read('public/css/styles.css').match(/:root\s*\{[^}]*\}/);
  if (!tokens) throw new Error(':root tokens not found in public/css/styles.css');
  const age = read('public/js/calculators/age.js').replace(/^export\s+(?=function\b)/gm, '');
  const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    '<style>\n' + tokens[0] + '\n' + fs.readFileSync(path.join(__dirname, 'bedside-app.css'), 'utf8') + '</style>\n' +
    '<script>/*__PA__*/</script>\n</head><body>\n<main id="bedside">\n' + read('public/components/bedside.html') + '\n</main>\n' +
    inlineScript(read('public/js/calc-math.js')) +
    inlineScript(read('public/js/fenton.js')) +
    inlineScript('window._DRUGS = ' + JSON.stringify(JSON.parse(read('public/data/drugs.json'))) + ';') +
    inlineScript('(function () {\n' + age + '\nwindow._parseAgeMonths = parseAgeMonths;\n})();') +
    inlineScript(bedsideModules().map((n) => asScript(n + '.js', read('public/js/bedside/' + n + '.js'))).join('\n')) +
    inlineScript(fs.readFileSync(path.join(__dirname, 'bedside-bridge.js'), 'utf8')) +
    '</body></html>\n';
  return '// Generated by mobile/scripts/sync-shared.js from the web\'s Bedside. Do not edit.\n' +
    'module.exports = ' + JSON.stringify(html) + ';\n';
}

// The pictures the Bedside markup and scripts link to.
function bedsidePictures() {
  const text = read('public/components/bedside.html') + bedsideModules().map((n) => read('public/js/bedside/' + n + '.js')).join('\n');
  return [...new Set([...text.matchAll(/data-img-src="([^"]+)"/g)].map((m) => m[1]))].sort();
}

// ── The notes editor ─────────────────────────────────────────────────────
// The website's Tiptap build and its editor rules from styles.css, with the
// app's sizing (notes-editor-app.css) and the toolbar and messages
// (notes-editor-bridge.js), so a note edited on the phone is the same HTML
// as one edited on the web.
function notesEditorPage() {
  const css = read('public/css/styles.css');
  const tokens = css.match(/:root\s*\{[^}]*\}/);
  if (!tokens) throw new Error(':root tokens not found in public/css/styles.css');
  const rules = css.split('\n').filter((l) => /^\.(tp-|ProseMirror|notes-body-editor )/.test(l.trim())).join('\n');
  if (!/\.tp-toolbar\{/.test(rules) || !/\.notes-body-editor \.ProseMirror/.test(rules)) throw new Error('the notes editor rules were not found in public/css/styles.css');
  const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">\n' +
    '<style>\n' + tokens[0] + '\n' + rules + '\n' + fs.readFileSync(path.join(__dirname, 'notes-editor-app.css'), 'utf8') + '</style>\n' +
    '<script>/*__PA__*/</script>\n</head><body>\n<div id="note" class="notes-body-editor"></div>\n' +
    inlineScript(read('public/vendor/tiptap.bundle.js')) +
    inlineScript(fs.readFileSync(path.join(__dirname, 'notes-editor-bridge.js'), 'utf8')) +
    '</body></html>\n';
  return '// Generated by mobile/scripts/sync-shared.js from the web\'s notes editor. Do not edit.\n' +
    'module.exports = ' + JSON.stringify(html) + ';\n';
}

// ── Citations ────────────────────────────────────────────────────────────
// The web's own citation module (public/js/assistant/citations.js): the
// single place that decides what counts as a citation, numbers chips by
// first appearance, and orders the sources sheet — copied unchanged, with a
// header, so the app can never drift from it the way the old hand-written
// mobile/src/lib/citations.ts did. test/citations-sync.test.cjs fails if this
// copy no longer matches the website's file byte for byte, after the header.
function assistantCitationsModule() {
  return '// Generated by mobile/scripts/sync-shared.js from the web\'s\n' +
    '// public/js/assistant/citations.js. Do not edit here — edit that file and\n' +
    '// re-run the sync script; mobile/tests/citations-sync.test.cjs fails if this\n' +
    '// copy no longer matches it. mobile/src/lib/citations.ts wires it into the\n' +
    '// app\'s Markdown renderer; it is otherwise unchanged, ESM export syntax and\n' +
    '// all — Metro bundles it the same way it bundles every other app source file.\n' +
    read('public/js/assistant/citations.js');
}

// [file under mobile/, what writes it]
const GENERATED = [
  ['src/reference/milestones.json', milestones],
  ['src/reference/vaccine-names.json', vaccineNames],
  ['src/reference/well-visit-labels.json', wellVisitLabels],
  ['src/reference/shadess-domains.json', shadessDomains],
  ['src/reference/milestone-domains.json', milestoneDomains],
  ['src/shared/bedside-page.js', bedsidePage],
  ['src/shared/notes-editor-page.js', notesEditorPage],
  ['src/shared/citations.js', assistantCitationsModule],
];

module.exports = {
  COPIES, ASSETS, GENERATED, milestones, vaccineNames, wellVisitLabels, shadessDomains, milestoneDomains,
  bedsidePage, bedsidePictures, notesEditorPage, assistantCitationsModule,
};

if (require.main === module) {
  for (const [from, to] of COPIES) {
    fs.mkdirSync(path.dirname(path.join(app, to)), { recursive: true });
    fs.copyFileSync(path.join(repo, from), path.join(app, to));
    console.log('copied ' + from + ' -> mobile/src/' + to);
  }
  for (const [from, to] of ASSETS) {
    fs.mkdirSync(path.dirname(path.join(mobile, to)), { recursive: true });
    fs.copyFileSync(path.join(repo, from), path.join(mobile, to));
    console.log('copied ' + from + ' -> mobile/' + to);
  }
  for (const [to, make] of GENERATED) {
    fs.writeFileSync(path.join(mobile, to), make());
    console.log('wrote mobile/' + to);
  }
}
