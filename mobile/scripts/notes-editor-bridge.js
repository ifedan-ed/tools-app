// The notes editor in the app: the website's Tiptap (public/vendor/
// tiptap.bundle.js) with the website's extensions and toolbar commands
// (public/js/notes/editor.js), so a note written on the phone is the same
// HTML as one written on the web. Icons are drawn here (the web's come from
// Font Awesome, which the app does not carry). It tells the app when the
// note changes, answers when the app asks for the note (Save asks, so the
// last keystroke is never lost), and takes new content (a dictated note).
(function () {
  var T = window.Tiptap;
  function post(msg) {
    var text = JSON.stringify(msg);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent && window.parent !== window) window.parent.postMessage({ pedsNote: msg }, '*');
  }
  var icon = function (d) { return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var BUTTONS = [
    ['bold', 'Bold', '<b style="font-size:17px">B</b>'],
    ['italic', 'Italic', '<i style="font-size:17px;font-family:Georgia,serif">I</i>'],
    ['underline', 'Underline', '<u style="font-size:16px">U</u>'],
    ['strike', 'Strike', '<s style="font-size:16px">S</s>'],
    null,
    ['h2', 'Heading 2', 'H2'],
    ['h3', 'Heading 3', 'H3'],
    null,
    ['bulletList', 'Bullet list', icon('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>')],
    ['orderedList', 'Numbered list', icon('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5h1.5v4M3.5 9h3M3.5 14.5c.3-.9 2.8-1 2.8.4 0 1-2.8 1.9-2.8 3.1h3" stroke-width="1.6"/>')],
    ['blockquote', 'Quote', icon('<path d="M6 17c-1.5-1-2-2.6-2-4.5C4 9 6 7 8.5 6.5M15 17c-1.5-1-2-2.6-2-4.5 0-3.5 2-5.5 4.5-6"/>')],
    ['codeBlock', 'Code', icon('<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>')],
    null,
    ['link', 'Link', icon('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>')],
    null,
    ['clear', 'Clear formatting', icon('<path d="M5 6h11M10 6l-3 13M14 14l6 6M20 14l-6 6"/>')],
  ];
  var toolbar = '<div class="tp-toolbar" role="toolbar" aria-label="Formatting">' + BUTTONS.map(function (b) {
    return b ? '<button type="button" class="tp-btn" data-cmd="' + b[0] + '" aria-label="' + b[1] + '" title="' + b[1] + '">' + b[2] + '</button>' : '<span class="tp-sep"></span>';
  }).join('') + '</div>' +
    '<div class="tp-link-bar" style="display:none;">' +
      '<input type="url" class="tp-link-input" placeholder="https://" aria-label="Link address">' +
      '<button type="button" class="tp-link-apply">Apply</button>' +
      '<button type="button" class="tp-link-remove">Remove</button>' +
      '<button type="button" class="tp-link-cancel" aria-label="Close">×</button>' +
    '</div>';

  var wrap = document.getElementById('note');
  wrap.innerHTML = toolbar + '<div class="tp-content"></div>';
  var ed = new T.Editor({
    element: wrap.querySelector('.tp-content'),
    extensions: [T.StarterKit, T.Link.configure({ openOnClick: false, autolink: true }), T.Underline],
    content: window.__PA_NOTE__ || '',
    autofocus: window.__PA_FOCUS__ ? 'end' : false,
    onUpdate: function () {
      sendBody();
      state();
    },
    onSelectionUpdate: function () { state(); },
  });
  // The website's getBody: an empty editor is an empty note.
  function body() { var html = ed.getHTML(); return (html === '<p></p>' || html === '') ? '' : html; }
  function sendBody() { post({ type: 'change', body: body() }); }

  var bar = wrap.querySelector('.tp-toolbar');
  var linkBar = wrap.querySelector('.tp-link-bar');
  var linkInput = wrap.querySelector('.tp-link-input');
  function run(cmd) {
    var c = ed.chain().focus();
    switch (cmd) {
      case 'bold': c.toggleBold().run(); break;
      case 'italic': c.toggleItalic().run(); break;
      case 'underline': c.toggleUnderline().run(); break;
      case 'strike': c.toggleStrike().run(); break;
      case 'h2': c.toggleHeading({ level: 2 }).run(); break;
      case 'h3': c.toggleHeading({ level: 3 }).run(); break;
      case 'bulletList': c.toggleBulletList().run(); break;
      case 'orderedList': c.toggleOrderedList().run(); break;
      case 'blockquote': c.toggleBlockquote().run(); break;
      case 'codeBlock': c.toggleCodeBlock().run(); break;
      case 'clear': c.unsetAllMarks().clearNodes().run(); break;
      case 'link':
        if (linkBar.style.display === 'none') {
          linkInput.value = ed.getAttributes('link').href || '';
          linkBar.style.display = 'flex';
          setTimeout(function () { linkInput.focus(); }, 0);
        } else linkBar.style.display = 'none';
        break;
    }
    state();
  }
  // A press keeps the caret where it was (mousedown, as on the web; a touch
  // on a phone becomes one).
  bar.addEventListener('mousedown', function (e) {
    var btn = e.target.closest('.tp-btn[data-cmd]');
    if (!btn) return;
    e.preventDefault();
    run(btn.dataset.cmd);
  });
  function applyLink() {
    var url = linkInput.value.trim();
    if (url) ed.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    linkBar.style.display = 'none';
  }
  wrap.querySelector('.tp-link-apply').addEventListener('mousedown', function (e) { e.preventDefault(); applyLink(); });
  wrap.querySelector('.tp-link-remove').addEventListener('mousedown', function (e) { e.preventDefault(); ed.chain().focus().unsetLink().run(); linkBar.style.display = 'none'; });
  wrap.querySelector('.tp-link-cancel').addEventListener('mousedown', function (e) { e.preventDefault(); linkBar.style.display = 'none'; });
  linkInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
    if (e.key === 'Escape') linkBar.style.display = 'none';
  });
  function state() {
    bar.querySelectorAll('.tp-btn[data-cmd]').forEach(function (btn) {
      var cmd = btn.dataset.cmd;
      var on = cmd === 'h2' ? ed.isActive('heading', { level: 2 }) : cmd === 'h3' ? ed.isActive('heading', { level: 3 })
        : cmd === 'clear' ? false : ed.isActive(cmd);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // New content from the app (a dictated note): replaces what is there.
  window.__paSetContent = function (html) {
    ed.commands.setContent(html || '<p></p>', { emitUpdate: true });
    sendBody();
  };
  // The note as it is now, for the app's Save.
  window.__paGetBody = function (id) { post({ type: 'body', id: id, body: body() }); };
  window.addEventListener('message', function (e) {
    var msg = e.data && e.data.pedsNoteSet;
    if (msg && typeof msg.body === 'string') window.__paSetContent(msg.body);
    if (e.data && e.data.pedsNoteGet) window.__paGetBody(e.data.pedsNoteGet);
  });
  state();
  post({ type: 'ready' });
})();
