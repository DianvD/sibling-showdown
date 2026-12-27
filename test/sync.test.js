'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Sync = require('../sync.js');
const G = require('../game.js');

// A stand-in for the game server: same rules as the real one (club key, newer versions only).
function fakeServer(key) {
  const rooms = new Map();
  const seen = [];
  function reply(status, obj) {
    return { status, ok: status >= 200 && status < 300, json: async () => obj };
  }
  async function fetchImpl(url, opts = {}) {
    seen.push({ url, method: opts.method || 'GET', body: opts.body || '', headers: opts.headers || {} });
    if (url === 'api/health') return reply(200, { ok: true, sync: true });
    if ((opts.headers || {}).Authorization !== 'Bearer ' + key) return reply(401, { error: 'club key required' });
    const m = /^api\/rooms\/([A-Za-z0-9_-]{22})(?:\?v=(\d+))?$/.exec(url);
    if (!m) return reply(404, {});
    const room = rooms.get(m[1]);
    if (opts.method === 'PUT') {
      const b = JSON.parse(opts.body);
      if (room && b.v <= room.v) return reply(409, { v: room.v });
      rooms.set(m[1], b);
      return reply(200, { v: b.v });
    }
    if (!room) return reply(404, {});
    if (m[2] !== undefined && room.v === Number(m[2])) return reply(204, null);
    return reply(200, room);
  }
  return { fetchImpl, rooms, seen };
}

const KEY = 'club-key-for-tests-0123456789abcdefghijklm';

test('a game secret gives a room name and a key, and the two never repeat across games', async () => {
  const a = Sync.randomSecret(), b = Sync.randomSecret();
  assert.ok(Sync.validSecret(a) && Sync.validSecret(b));
  assert.notStrictEqual(a, b);
  const ra = await Sync.derive(a), rb = await Sync.derive(b);
  assert.match(ra.id, /^[A-Za-z0-9_-]{22}$/);
  assert.notStrictEqual(ra.id, rb.id);
  assert.ok(!ra.id.includes(a.slice(0, 8)), 'the room name must not reveal the secret');
  assert.strictEqual((await Sync.derive(a)).id, ra.id);
  await assert.rejects(Sync.derive('too-short'), { code: 'bad' });
});

test('a sealed game opens only with its own secret and only if untouched', async () => {
  const secret = Sync.randomSecret();
  const text = 'a game with names: Sam vs Alex 😈';
  const blob = await Sync.seal(secret, 7, text);
  assert.match(blob, /^[A-Za-z0-9_-]+$/);
  assert.strictEqual(await Sync.open(secret, 7, blob), text);
  assert.notStrictEqual(await Sync.seal(secret, 7, text), blob, 'every seal uses a fresh nonce');
  await assert.rejects(Sync.open(Sync.randomSecret(), 7, blob), { code: 'bad' });
  const flipped = blob.slice(0, 20) + (blob[20] === 'A' ? 'B' : 'A') + blob.slice(21);
  await assert.rejects(Sync.open(secret, 7, flipped), { code: 'bad' });
  await assert.rejects(Sync.open(secret, 7, 'AAAA'), { code: 'bad' });
  await assert.rejects(Sync.open(secret, 7, '!!not base64!!'), { code: 'bad' });
});

test('a sealed game cannot be passed off as another version of itself', async () => {
  const secret = Sync.randomSecret();
  const blob = await Sync.seal(secret, 5, 'position after four moves');
  await assert.rejects(Sync.open(secret, 6, blob), { code: 'bad' });
  await assert.rejects(Sync.open(secret, 1000, blob), { code: 'bad' });
  for (const v of [0, -1, 1.5, 1001, NaN, '5', null]) {
    await assert.rejects(Sync.seal(secret, v, 'x'), { code: 'bad' }, String(v));
    await assert.rejects(Sync.open(secret, v, blob), { code: 'bad' }, String(v));
  }
  // The same trick played by a server that holds the club key but not the game's secret.
  const srv = fakeServer(KEY);
  const api = Sync.client('api', () => KEY, srv.fetchImpl);
  await api.push(secret, 5, 'position after four moves');
  const id = (await Sync.derive(secret)).id;
  srv.rooms.set(id, { v: 9, d: srv.rooms.get(id).d });
  await assert.rejects(api.pull(secret, 5), { code: 'bad' });
  srv.rooms.set(id, { v: 100000, d: srv.rooms.get(id).d });
  await assert.rejects(api.pull(secret, 5), { code: 'server' });
});

test('the server only ever sees an unreadable blob', async () => {
  const srv = fakeServer(KEY);
  const api = Sync.client('api', () => KEY, srv.fetchImpl);
  const game = G.newGame();
  game.names = ['Sam', 'Alex'];
  const secret = Sync.randomSecret();
  const encoded = G.encodeGame(game, 0);
  assert.deepStrictEqual(await api.push(secret, 1, encoded), { status: 'ok' });
  const sent = srv.seen.map((r) => r.url + ' ' + r.body).join('\n');
  for (const secretThing of [secret, encoded, game.id, 'Sam', 'Alex']) {
    assert.ok(!sent.includes(secretThing), 'leaked: ' + secretThing);
  }
});

test('push and pull follow the version rules', async () => {
  const srv = fakeServer(KEY);
  const api = Sync.client('api', () => KEY, srv.fetchImpl);
  const secret = Sync.randomSecret();
  assert.deepStrictEqual(await api.pull(secret, 0), { status: 'none' });
  assert.deepStrictEqual(await api.push(secret, 2, 'two'), { status: 'ok' });
  assert.deepStrictEqual(await api.pull(secret, 2), { status: 'same' });
  assert.deepStrictEqual(await api.pull(secret, 1), { status: 'new', v: 2, text: 'two' });
  assert.deepStrictEqual(await api.push(secret, 2, 'again'), { status: 'behind' });
  assert.deepStrictEqual(await api.push(secret, 1, 'older'), { status: 'behind' });
  assert.deepStrictEqual(await api.push(secret, 3, 'three'), { status: 'ok' });
  assert.deepStrictEqual(await api.pull(secret, 0), { status: 'new', v: 3, text: 'three' });
  // A phone that is AHEAD of the server (the server lost the room and the other phone re-sent
  // an earlier position) is told what the server holds, so it can send its newer one again.
  assert.deepStrictEqual(await api.pull(secret, 4), { status: 'new', v: 3, text: 'three' });
  // Another game's secret reaches another room.
  assert.deepStrictEqual(await api.pull(Sync.randomSecret(), 0), { status: 'none' });
});

test('a blob moved into another room, or swapped by the server, is refused', async () => {
  const srv = fakeServer(KEY);
  const api = Sync.client('api', () => KEY, srv.fetchImpl);
  const a = Sync.randomSecret(), b = Sync.randomSecret();
  await api.push(a, 1, 'game a');
  await api.push(b, 1, 'game b');
  const ida = (await Sync.derive(a)).id, idb = (await Sync.derive(b)).id;
  srv.rooms.set(ida, { v: 2, d: srv.rooms.get(idb).d });
  await assert.rejects(api.pull(a, 0), { code: 'bad' });
  srv.rooms.set(ida, { v: 3, d: 'not-a-real-blob-at-all-0000000000000000000' });
  await assert.rejects(api.pull(a, 0), { code: 'bad' });
});

test('a wrong club key and an unreachable server are told apart', async () => {
  const srv = fakeServer(KEY);
  const wrong = Sync.client('api', () => 'some-other-key-0123456789abcdefghijklmnop', srv.fetchImpl);
  const secret = Sync.randomSecret();
  await assert.rejects(wrong.push(secret, 1, 'x'), { code: 'auth' });
  await assert.rejects(wrong.pull(secret, 0), { code: 'auth' });
  assert.strictEqual(srv.rooms.size, 0);
  const down = Sync.client('api', () => KEY, async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(down.push(secret, 1, 'x'), { code: 'net' });
  await assert.rejects(down.pull(secret, 0), { code: 'net' });
});

test('the probe finds a game server and is quiet about everything else', async () => {
  const srv = fakeServer(KEY);
  assert.strictEqual(await Sync.client('api', () => KEY, srv.fetchImpl).probe(), true);
  const page404 = async () => ({ status: 404, ok: false, json: async () => ({}) });
  assert.strictEqual(await Sync.client('api', () => KEY, page404).probe(), false);
  const html = async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('not json'); } });
  assert.strictEqual(await Sync.client('api', () => KEY, html).probe(), false);
  const syncOff = async () => ({ status: 200, ok: true, json: async () => ({ ok: true, sync: false }) });
  assert.strictEqual(await Sync.client('api', () => KEY, syncOff).probe(), false);
  const down = async () => { throw new TypeError('fetch failed'); };
  assert.strictEqual(await Sync.client('api', () => KEY, down).probe(), false);
});

test('key and secret shapes are checked', () => {
  assert.ok(Sync.validKey(KEY));
  for (const bad of ['', 'short', 'has spaces in it 0123456789', 'x'.repeat(129), null, 42, 'bad/chars+0123456789abcdef']) {
    assert.ok(!Sync.validKey(bad), String(bad));
  }
  for (const bad of ['', 'x'.repeat(21), 'x'.repeat(23), null, 'has space 0123456789ab']) {
    assert.ok(!Sync.validSecret(bad), String(bad));
  }
});
