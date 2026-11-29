// The app's sign-in (src/lib/signin.ts): what each answer of the server's
// /api/auth/signin/* means for the screen, the refusal's sentence, and that
// every step asks as the app (its token in the body, never a cookie).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cardKey, deviceLabel, groupedKey, post, refusalOf, screenFor, signInConfig, SignInError } = require('../src/lib/signin.ts');

// The phone's secure store as post() sees it (lib/storage's load and save):
// a Map, or one whose reads and writes fail as a locked Keychain does.
const memoryStore = (entries = []) => {
  const kept = new Map(entries);
  return { kept, load: async (k) => kept.get(k) ?? null, save: async (k, v) => { kept.set(k, v); } };
};
const brokenStore = () => ({ load: async () => { throw new Error('locked'); }, save: async () => { throw new Error('locked'); } });

test('each answer moves the screen; signed in without a token is a fault, not a sign-in', () => {
  assert.deepEqual(screenFor({ status: 'signed_in', token: 'tok' }), { name: 'done', token: 'tok' });
  assert.throws(() => screenFor({ status: 'signed_in' }), /didn't finish/);
  assert.deepEqual(screenFor({ status: 'second_step', methods: ['totp', 'recovery_code'] }), { name: 'second', methods: ['totp', 'recovery_code'] });
  assert.deepEqual(screenFor({ status: 'setup_second_step' }), { name: 'setup' });
  assert.deepEqual(screenFor({ status: 'code_sent' }), { name: 'code' });
  assert.deepEqual(screenFor({ status: 'started' }), { name: 'password' });
});

test('a refusal says the server\'s sentence; without one, a plain fallback', () => {
  assert.deepEqual(refusalOf(401, { error: 'x', detail: { reason: 'wrong_password', message: "That email and password don't match." } }),
    { reason: 'wrong_password', message: "That email and password don't match." });
  assert.deepEqual(refusalOf(400, { error: 'Plain words' }), { reason: '', message: 'Plain words' });
  assert.match(refusalOf(429, {}).message, /Too many attempts/);
});

test('every step is sent as the app, to the server typed, and a refusal is thrown with its reason', async () => {
  const seen = [];
  global.fetch = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith('/password')) return { ok: false, status: 401, json: async () => ({ detail: { reason: 'wrong_password', message: 'No.' } }) };
    return { ok: true, status: 200, json: async () => ({ status: 'started', flow: 'f' }) };
  };
  assert.deepEqual(await post('https://tools.example', 'start', { email: 'a@b.test', device: deviceLabel('ios') }, memoryStore()), { status: 'started', flow: 'f' });
  await assert.rejects(post('https://tools.example', 'password', { flow: 'f', password: 'x' }, memoryStore()), (e) => e instanceof SignInError && e.reason === 'wrong_password' && e.status === 401);
  assert.equal(seen[0].url, 'https://tools.example/api/auth/signin/start');
  assert.deepEqual(seen[0].body, { email: 'a@b.test', device: 'PedsHub Tools for iPhone', app: true });
  assert.equal(seen[1].body.app, true);
  global.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(post('https://tools.example', 'start', {}, memoryStore()), (e) => e.reason === 'offline');
});

test('known device: the kept token goes with every step, and a signed-in answer\'s new one is kept', async () => {
  const SRV = 'https://tools.example';
  const cards = memoryStore([[cardKey(SRV), 'kd1.old.mac']]);
  const seen = [];
  global.fetch = async (url, init) => {
    seen.push(JSON.parse(init.body));
    if (url.endsWith('/start')) return { ok: true, status: 200, json: async () => ({ status: 'started', flow: 'f' }) };
    return { ok: true, status: 200, json: async () => ({ status: 'signed_in', token: 'tok', known_device: 'kd1.new.mac' }) };
  };
  await post(SRV, 'start', { email: 'a@b.test' }, cards);
  assert.equal(seen[0].known_device, 'kd1.old.mac', 'the start counts this phone as known');
  const a = await post(SRV, 'password', { flow: 'f', password: 'pw' }, cards);
  assert.equal(seen[1].known_device, 'kd1.old.mac', 'the finishing step too, so the server keeps the device id');
  assert.equal(a.known_device, 'kd1.new.mac');
  assert.equal(cards.kept.get(cardKey(SRV)), 'kd1.new.mac');
  await post(SRV, 'start', { email: 'a@b.test' }, cards);
  assert.equal(seen[2].known_device, 'kd1.new.mac', 'the next sign-in sends the new one');
});

test('known device: none kept means no field; other answers and refusals keep nothing', async () => {
  const SRV = 'https://tools.example';
  const cards = memoryStore();
  let body;
  let answer = { ok: true, status: 200, json: async () => ({ status: 'second_step', methods: ['totp'], known_device: 'kd1.x.y' }) };
  global.fetch = async (_url, init) => { body = JSON.parse(init.body); return answer; };
  await post(SRV, 'password', { flow: 'f', password: 'pw' }, cards);
  assert.equal('known_device' in body, false);
  assert.equal(cards.kept.size, 0, 'only a finished sign-in hands a token');
  answer = { ok: false, status: 401, json: async () => ({ detail: { reason: 'wrong_password', message: 'No.' } }) };
  await assert.rejects(post(SRV, 'password', { flow: 'f', password: 'x' }, cards));
  answer = { ok: true, status: 200, json: async () => ({ status: 'signed_in', token: 'tok' }) };
  await post(SRV, 'password', { flow: 'f', password: 'pw' }, cards);
  assert.equal(cards.kept.size, 0, 'an answer without a token leaves nothing');
});

test('known device: one token per server, never sent to another', async () => {
  const cards = memoryStore([[cardKey('https://tools.example'), 'kd1.a.b']]);
  let body;
  global.fetch = async (_url, init) => { body = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ status: 'started' }) }; };
  await post('https://other.example', 'start', { email: 'a@b.test' }, cards);
  assert.equal(body.known_device, undefined);
  assert.equal(cardKey('https://tools.example:8443/'), 'known_device.tools.example_8443');
  assert.match(cardKey('http://x.test/a b'), /^[A-Za-z0-9._-]+$/);
});

test('known device: a secure store that fails never stops the sign-in', async () => {
  let body;
  global.fetch = async (_url, init) => { body = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ status: 'signed_in', token: 'tok', known_device: 'kd1.n.m' }) }; };
  const a = await post('https://tools.example', 'password', { flow: 'f', password: 'pw' }, brokenStore());
  assert.equal(a.token, 'tok');
  assert.equal(body.known_device, undefined);
});

test('the screen sends every step with the secure store, and sign-out keeps the token', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/app/signin.tsx'), 'utf8');
  const calls = screen.match(/await post(<[^>]*>)?\(srv, [^\n]*/g) || [];
  assert.ok(calls.length >= 8);
  for (const c of calls) assert.match(c, /, cards\)/, c);
  assert.match(screen, /const cards: CardStore = \{ load: loadKept, save: saveKept \}/);
  const session = fs.readFileSync(path.join(__dirname, '../src/lib/session.tsx'), 'utf8');
  assert.doesNotMatch(session, /known_device/);
});

test('the server\'s config: off is null, unreachable is thrown', async () => {
  global.fetch = async () => ({ ok: true, json: async () => ({ enabled: true, join: 'open', methods: ['password', 'email_code'], accountUrl: null }) });
  assert.deepEqual(await signInConfig('https://t'), { join: 'open', methods: ['password', 'email_code'], accountUrl: null });
  global.fetch = async () => ({ ok: true, json: async () => ({ enabled: false }) });
  assert.equal(await signInConfig('https://t'), null);
  global.fetch = async () => ({ ok: false, status: 502, json: async () => ({}) });
  await assert.rejects(signInConfig('https://t'));
  assert.equal(groupedKey('ABCDEFGHIJ'), 'ABCD EFGH IJ');
});

test('no browser sheet and no one-time code any more: the screen is native and JavaScript only', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/app/signin.tsx'), 'utf8');
  assert.doesNotMatch(screen, /openAuthSessionAsync|app_redirect|challenge/);
  assert.match(screen, /post<Answer>\(srv, "password"/);
  const auth = fs.readFileSync(path.join(__dirname, '../src/lib/auth.ts'), 'utf8');
  assert.doesNotMatch(auth, /expo-web-browser|\/api\/auth\/oidc|app\/token/);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  for (const dep of ['react-native-passkey']) assert.equal((pkg.dependencies || {})[dep], undefined, 'no native module added: an update, not a store build');
});

// The sign-in screen's options (SignInOptions): kept ones show at once, the
// server's answer replaces and is kept, "unreachable" only with nothing kept.
const { SignInOptions, KEPT_OPTIONS_KEY, keptOptions } = require('../src/lib/signin.ts');
const optionsStore = (entries = []) => {
  const kept = new Map(entries);
  return { kept, get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, remove: async (k) => { kept.delete(k); } };
};
const CFG = { join: 'open', methods: ['password', 'email_code'], accountUrl: null };

test('kept sign-in options show before the server answers, then its answer is kept', async () => {
  const store = optionsStore([[KEPT_OPTIONS_KEY, JSON.stringify({ ...CFG, methods: ['email_code'] })]]);
  const seen = [];
  let answer;
  const asked = new Promise((r) => { answer = r; });
  const o = new SignInOptions(store, () => asked, (c, mode) => seen.push([c?.methods.join(','), mode]));
  const done = o.ask('https://x');
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(seen, [['email_code', 'ready']]);
  answer(CFG);
  await done;
  assert.deepEqual(seen.at(-1), ['password,email_code', 'ready']);
  assert.deepEqual(JSON.parse(store.kept.get(KEPT_OPTIONS_KEY)).methods, ['password', 'email_code']);
});

test('server unreachable: kept options stay; with none kept the screen says unreachable', async () => {
  const down = async () => { throw new Error('Network request failed'); };
  const seen = [];
  await new SignInOptions(optionsStore([[KEPT_OPTIONS_KEY, JSON.stringify(CFG)]]), down, (c, m) => seen.push(m)).ask('x');
  assert.deepEqual(seen, ['ready', 'ready']);
  const fresh = [];
  await new SignInOptions(optionsStore(), down, (c, m) => fresh.push(m)).ask('x');
  assert.deepEqual(fresh, ['unreachable']);
});

test('sign-in switched off on the server: off, and nothing kept', async () => {
  const store = optionsStore([[KEPT_OPTIONS_KEY, JSON.stringify(CFG)]]);
  const seen = [];
  await new SignInOptions(store, async () => null, (c, m) => seen.push(m)).ask('x');
  assert.equal(seen.at(-1), 'off');
  assert.equal(store.kept.has(KEPT_OPTIONS_KEY), false);
});

test('kept options that are not whole are no options', () => {
  assert.equal(keptOptions('{bad'), null);
  assert.equal(keptOptions(JSON.stringify({ join: 'x', methods: [] })), null);
  assert.deepEqual(keptOptions(JSON.stringify(CFG)), CFG);
});
