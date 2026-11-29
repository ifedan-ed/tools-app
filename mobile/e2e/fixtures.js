// A signed-in phone (the app's server and token in storage) whose /api calls
// are answered by the test: `api(handlers)` maps a path prefix to a reply.
const base = require('@playwright/test');

exports.test = base.test.extend({
  signedIn: [async ({ context, baseURL }, use) => {
    await context.addInitScript((server) => {
      try { localStorage.setItem('pa:server', server); localStorage.setItem('pa:token', 'test-token'); } catch { /* storage off */ }
    }, baseURL);
    await use(true);
  }, { auto: true }],

  api: [async ({ context }, use) => {
    const handlers = [];
    const seen = [];
    await context.route('**/api/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.replace(/^\/api/, '');
      let body = null;
      try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = req.postData(); }
      seen.push({ method: req.method(), path, body });
      // The most specific path wins (/my-resources/1/preview over /my-resources/1); then the latest added.
      const hit = handlers
        .filter((h) => (h.method ? h.method === req.method() : true) && path.startsWith(h.path))
        .reduce((best, h) => (!best || h.path.length > best.path.length ? h : best), null);
      const reply = hit ? await hit.reply({ path, body, method: req.method() }) : { success: true, chats: [], examples: [], encounters: [], notes: [], extensions: [], resources: [] };
      if (reply && reply.__raw) return route.fulfill(reply.__raw);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply) });
    });
    await use({
      on(path, reply, method) { handlers.unshift({ path, reply: typeof reply === 'function' ? reply : () => reply, method }); },
      calls(path) { return seen.filter((c) => c.path.startsWith(path)); },
    });
  }, { auto: true }],

  pageErrors: [async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) errors.push(m.text()); });
    await use(errors);
    base.expect(errors, 'errors on the page').toEqual([]);
  }, { auto: true }],
});

exports.expect = base.expect;

/** A server-sent-events reply, as /clinical-assistant/chat/stream sends it. */
exports.sse = (events) => ({ __raw: {
  status: 200, contentType: 'text/event-stream',
  body: events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join(''),
} });
