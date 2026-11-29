// How a source is described under its title, in plain words: at most two
// badges, and one meta line. Shared by the website's Sources panel and the
// phone app's Sources sheet (copied into the app by
// mobile/scripts/sync-shared.js), so both say the same thing about a source.
// Ranking numbers (priority, boost and score) are for admins only: they
// explain the search, not the source. Self-contained: no imports.

// Raw values the index stores, as a reader should see them. Anything not
// listed is title-cased ("dosing_table" becomes "Dosing Table").
var LABELS = {
  flowchart: 'Flowchart',
  local_pathway: 'Local pathway'
};

function titleCase(value) {
  return String(value).replace(/[_-]+/g, ' ').trim().replace(/\s+/g, ' ')
    .replace(/(^|\s)(\S)/g, function (_, gap, first) { return gap + first.toUpperCase(); });
}

export function sourceLabel(value) {
  if (value === undefined || value === null) return '';
  var raw = String(value).trim();
  if (!raw) return '';
  var known = LABELS[raw.toLowerCase()];
  return known || titleCase(raw);
}

// At most two badges: the source's category, then its visual kind, each in
// plain words, without repeats. A paper has none: its meta line says PubMed.
export function sourceBadges(source) {
  var badges = [];
  if (isPubMedSource(source)) return badges;
  [source && source.category, source && source.visual_kind].forEach(function (value) {
    var label = sourceLabel(value);
    if (label && badges.indexOf(label) === -1) badges.push(label);
  });
  return badges.slice(0, 2);
}

// A PubMed abstract the assistant searched (source_type "pubmed"), not a
// passage of a library book.
export function isPubMedSource(source) {
  return !!source && source.source_type === 'pubmed';
}

// A paper's reference in Vancouver style, without its PMID (the caller adds
// "PMID: n", linked where it can be): "Smith JA, Jones B. Title. Journal.
// 2018;141(4):e20173000." Six authors at most, then "et al."; parts PubMed
// lacks are left out with their punctuation. withDoi adds "doi: …." at the
// end, as the printed reference list has it.
export function paperCitation(source, withDoi) {
  if (!source) return '';
  var authors = Array.isArray(source.authors) ? source.authors.filter(Boolean).map(String) : [];
  var names = authors.slice(0, 6).join(', ') + (authors.length > 6 ? ', et al' : '');
  var parts = [];
  if (names) parts.push(sentence(names));
  var title = String(source.title || '').trim();
  if (title) parts.push(sentence(title));
  if (source.journal) parts.push(sentence(String(source.journal).trim()));
  var where = String(source.year || '');
  if (source.volume) where += (where ? ';' : '') + source.volume + (source.issue ? '(' + source.issue + ')' : '');
  if (source.pages) where += ':' + source.pages;
  if (where) parts.push(where + '.');
  if (withDoi && source.doi) parts.push('doi: ' + source.doi + '.');
  return parts.join(' ');
}

// The PMID's PubMed page: the url the server sent, or one built from it.
export function paperUrl(source) {
  if (!source) return '';
  if (/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//.test(String(source.url || ''))) return String(source.url);
  return /^\d+$/.test(String(source.pmid || '')) ? 'https://pubmed.ncbi.nlm.nih.gov/' + source.pmid + '/' : '';
}

// A reference part ends with one full stop, never two ("Title?." stays "Title?").
function sentence(text) {
  return /[.?!]$/.test(text) ? text : text + '.';
}

// A source's pages in words: "page 6", "pages 1042, 1045", or "". A source
// the server numbered (one per book or document) lists its cited pages in
// page_list; a passage, as older saved chats hold them, has one page.
export function pagesText(source) {
  if (!source) return '';
  var list = Array.isArray(source.page_list) ? source.page_list : [];
  if (list.length > 1) return 'pages ' + list.join(', ');
  var page = list.length ? list[0] : source.page || source.page_number || source.pageNumber;
  return page ? 'page ' + page : '';
}

// The meta line's parts, in order: "Page N" (or "Pages N, M"), the document type, "Not cited"
// for a source the search found but the answer did not cite, then — for
// admins only — the source's priority, its boost ("1.25x", only when it is
// not 1) and its score ("score 0.812"). Joined with " · " by the caller.
export function sourceMeta(source, isAdmin) {
  var parts = [];
  if (!source) return parts;
  if (isPubMedSource(source)) {
    // A paper: its label, in place of a book's page and type.
    parts.push('PubMed');
    if (source.uncited) parts.push('Not cited');
    return parts;
  }
  var pages = pagesText(source);
  if (pages) parts.push(pages.charAt(0).toUpperCase() + pages.slice(1));
  var docType = sourceLabel(source.doc_type || source.type);
  if (docType) parts.push(docType);
  if (source.uncited) parts.push('Not cited');
  if (isAdmin) {
    var priority = sourceLabel(source.source_priority);
    if (priority) parts.push(priority);
    if (source.source_boost != null && source.source_boost !== '' && Number(source.source_boost) !== 1 && !isNaN(Number(source.source_boost))) {
      parts.push(Number(source.source_boost).toFixed(2) + 'x');
    }
    if (source.score != null && source.score !== '' && !isNaN(Number(source.score))) parts.push('score ' + Number(source.score).toFixed(3));
  }
  return parts;
}
