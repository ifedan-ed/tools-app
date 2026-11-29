// The Bedside page's side of the app: shows the one section the app opened,
// fills in the weight the app was given, lays tables out for a phone and
// passes picture taps and errors to the app. Packed into the page by
// sync-shared.js; window.__PA = { section, weight } is set before it runs.
(function () {
  var opts = window.__PA || {};
  function post(msg) {
    var text = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent && window.parent !== window) window.parent.postMessage({ pedsBedside: msg }, '*');
  }
  window.addEventListener('error', function (e) { post({ type: 'error', message: String(e.message || e.error || 'error') }); });

  // One section; the pills row and the age estimator belong to the app's own screens.
  var section = document.getElementById('em-' + (opts.section || 'neonatal'));
  document.querySelectorAll('.em-section').forEach(function (el) { el.style.display = el === section ? '' : 'none'; });
  var pill = document.querySelector('[data-em]');
  if (pill && pill.parentElement) pill.parentElement.style.display = 'none';

  // The weight, into every kg field of the section that takes it (a field
  // whose range doesn't fit the number, like birth weight in grams, is left alone).
  var kg = Number(opts.weight);
  if (section && kg > 0) {
    section.querySelectorAll('input[type="number"][id$="-weight"]').forEach(function (input) {
      var min = parseFloat(input.min), max = parseFloat(input.max);
      if ((!isNaN(min) && kg < min) || (!isNaN(max) && kg > max)) return;
      input.value = String(kg);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  // Pictures open in the app's viewer.
  document.addEventListener('click', function (e) {
    var opener = e.target.closest && e.target.closest('[data-img-src]');
    if (!opener) return;
    e.preventDefault();
    e.stopPropagation();
    post({ type: 'image', src: opener.getAttribute('data-img-src'), title: opener.getAttribute('data-img-title') || '' });
  }, true);

  // Tables: each cell carries its column's heading, so a row can stand as a card.
  function label(table) {
    if (table.classList.contains('pa-stack')) return;
    var heads = Array.prototype.map.call(table.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
    if (heads.length < 3) return;
    table.querySelectorAll('tbody tr').forEach(function (tr) {
      Array.prototype.forEach.call(tr.children, function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); });
    });
    table.classList.add('pa-stack');
  }

  // A new result scrolls into view when it lands below the fold.
  var pending = null;
  function reveal(el) {
    if (!el || !el.getBoundingClientRect) return;
    var r = el.getBoundingClientRect();
    if (r.top > window.innerHeight - 80) window.scrollTo({ top: window.scrollY + r.top - 12, behavior: 'smooth' });
  }
  new MutationObserver(function (records) {
    var result = null;
    records.forEach(function (rec) {
      var t = rec.target;
      if (t.nodeType !== 1) return;
      t.querySelectorAll('table').forEach(label);
      var holder = t.id && /-result$/.test(t.id) ? t : (t.closest && t.closest('[id$="-result"]'));
      if (holder && !result && rec.addedNodes.length) result = holder;
    });
    if (result && result.offsetParent !== null) {
      clearTimeout(pending);
      pending = setTimeout(function () { reveal(result); }, 30);
    }
  }).observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll('table').forEach(label);

  post({ type: 'ready', section: opts.section || 'neonatal' });
})();
