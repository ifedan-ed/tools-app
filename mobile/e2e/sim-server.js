// The example server of the simulator walk (sim-walk.sh): made-up data only.
const http = require('http');
const NOW = '2026-10-04T08:00:00Z';
const slide = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#fff"/><text x="60" y="200" font-size="60">Slide ${n}</text></svg>`;
const chats = ['Croup: nebulized epinephrine', 'Febrile neonate workup at 21 days', 'Head injury CT decision rules']
  .map((title, i) => ({ id: 31 + i, title, created_at: NOW, updated_at: NOW, pinned: false }));
const REPLIES = [
  ['/auth/me', { user: { id: 7, email: 'maya.patel@clinic.example', name: 'Maya Patel', role: 'user' } }],
  ['/clinical-assistant/chats', { success: true, chats }],
  ['/models', { models: [{ id: 'litellm/a', name: 'Model A' }], defaultModel: 'litellm/a' }],
  ['/my-resources/1/preview', { success: true, pages: 5 }],
  ['/my-resources/1', { success: true, resource: { id: 1, title: 'Croup in children', kind: 'presentation', owned: true, created_at: NOW } }],
];
const NOTHING = { success: true, chats: [], examples: [], encounters: [], notes: [], extensions: [], resources: [] };
http.createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/api/, '');
  console.log(req.method, path);
  const page = path.match(/^\/my-resources\/1\/preview\/(\d+)/);
  if (page) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(slide(page[1])); }
  const hit = REPLIES.find(([p]) => path.startsWith(p));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(hit ? hit[1] : NOTHING));
}).listen(8787, '127.0.0.1');
