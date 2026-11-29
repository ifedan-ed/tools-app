// The page a RichBlock draws in: the website's own libraries, loaded from
// the server (/vendor/mermaid.min.js, /vendor/katex/ with mhchem for \ce{})
// and Chart.js from the URL the website uses — nothing is bundled into the
// app. The page reports its height ({ height }) once drawn, or { error }.

export type RichKind = "mermaid" | "chart" | "math";

/** A fence's language → what draws it (the website's citations.js rule). */
export function richKind(language: string): RichKind | null {
  const lang = String(language || "").trim().toLowerCase();
  if (lang === "mermaid") return "mermaid";
  if (lang === "chart" || lang === "chartjs") return "chart";
  return null;
}

// The website's Chart.js (public/index.html), with its integrity hash.
export const CHART_JS = "https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js";
const CHART_JS_SRI = "sha384-JUh163oCRItcbPme8pYnROHQMC6fNKTBWtRG3I3I0erJkzNgL7uxKlNwcrcFKeqF";

const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export function richHtml(kind: RichKind, source: string, server: string): string {
  const base = String(server || "").replace(/\/+$/, "");
  const head: string[] = [];
  let draw = "";
  if (kind === "mermaid") {
    head.push(`<script src="${base}/vendor/mermaid.min.js" onerror="fail()"></script>`);
    draw = `mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', flowchart: { useMaxWidth: true, htmlLabels: true } });
      mermaid.render('m' + Date.now(), SRC).then(function (out) { root.innerHTML = out.svg || ''; done(); }).catch(fail);`;
  } else if (kind === "chart") {
    head.push(`<script src="${CHART_JS}" integrity="${CHART_JS_SRI}" crossorigin="anonymous" referrerpolicy="no-referrer" onerror="fail()"></script>`);
    draw = `var cfg = JSON.parse(SRC); cfg.options = Object.assign({}, cfg.options, { animation: false, responsive: true, maintainAspectRatio: true });
      var c = document.createElement('canvas'); root.appendChild(c); new Chart(c.getContext('2d'), cfg); setTimeout(done, 50);`;
  } else {
    head.push(`<link rel="stylesheet" href="${base}/vendor/katex/katex.min.css">`);
    head.push(`<script src="${base}/vendor/katex/katex.min.js" onerror="fail()"></script>`);
    head.push(`<script src="${base}/vendor/katex/contrib/mhchem.min.js" onerror="fail()"></script>`);
    draw = `katex.render(SRC, root, { displayMode: true, throwOnError: false }); done();`;
  }
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#fff;color:#1f2937;font:15px -apple-system,system-ui,sans-serif}
#root{padding:12px;overflow-x:auto}#root svg{max-width:100%;height:auto}</style>
<script>
var SRC = ${json(source)};
function post(msg) { try { window.ReactNativeWebView ? window.ReactNativeWebView.postMessage(JSON.stringify(msg)) : parent.postMessage({ pedsRich: msg }, '*'); } catch (e) {} }
var reported = false;
function fail() { if (!reported) { reported = true; post({ error: true }); } }
function done() { if (!reported) { reported = true; post({ height: Math.ceil(document.getElementById('root').getBoundingClientRect().height) }); } }
window.onerror = function () { fail(); };
</script>
${head.join("\n")}
</head><body><div id="root"></div>
<script>var root = document.getElementById('root');
try { ${draw} } catch (e) { fail(); }</script>
</body></html>`;
}
