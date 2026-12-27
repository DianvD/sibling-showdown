/* Sibling Showdown: live sync. Optional: it only does anything when the site it is served
   from offers the rooms API and this phone has been given the club key.

   What leaves the phone is unreadable to the server: each game has its own random secret,
   shared only through the invite link. The room name and the encryption key both come from
   that secret, so the server stores a blob it cannot open under a name it cannot link to a game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY_RE = /^[A-Za-z0-9_-]{20,128}$/;      // the club key: lets a phone use the rooms API at all
  var SECRET_RE = /^[A-Za-z0-9_-]{22}$/;       // a game's own secret: 16 random bytes
  var cryptoObj = typeof crypto !== 'undefined' ? crypto : null;
  var subtle = cryptoObj && cryptoObj.subtle ? cryptoObj.subtle : null;

  function validKey(k) { return typeof k === 'string' && KEY_RE.test(k); }
  function validSecret(s) { return typeof s === 'string' && SECRET_RE.test(s); }
  function supported() { return !!subtle && typeof TextEncoder === 'function'; }

  function toB64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64(str) {
    var s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8(s) { return new TextEncoder().encode(s); }

  function randomSecret() {
    return toB64(cryptoObj.getRandomValues(new Uint8Array(16)));
  }

  // secret -> { id: the room's name on the server, key: the AES key }. Worked out once per game.
  var derived = Object.create(null);
  function derive(secret) {
    if (!validSecret(secret)) return Promise.reject(fail('bad', 'bad game secret'));
    if (!derived[secret]) {
      derived[secret] = Promise.all([
        subtle.digest('SHA-256', utf8('showdown-room-v1:' + secret)),
        subtle.digest('SHA-256', utf8('showdown-key-v1:' + secret))
      ]).then(function (d) {
        return subtle.importKey('raw', d[1], { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']).then(function (key) {
          return { id: toB64(new Uint8Array(d[0])).slice(0, 22), key: key };
        });
      });
    }
    return derived[secret];
  }

  var MAX_VERSION = 1000;                        // a game is at most 600 moves
  function validVersion(v) { return typeof v === 'number' && v % 1 === 0 && v >= 1 && v <= MAX_VERSION; }

  // text -> "iv + ciphertext" as base64url. The room name and the version are bound in, so a
  // blob cannot be replayed into another room or passed off as a newer version of itself.
  function seal(secret, v, text) {
    if (!validVersion(v)) return Promise.reject(fail('bad', 'bad version'));
    return derive(secret).then(function (room) {
      var iv = cryptoObj.getRandomValues(new Uint8Array(12));
      return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: utf8(room.id + ':' + v) }, room.key, utf8(text)).then(function (ct) {
        var body = new Uint8Array(ct), out = new Uint8Array(12 + body.length);
        out.set(iv, 0); out.set(body, 12);
        return toB64(out);
      });
    });
  }

  // Rejects if the blob was not made with this game's secret for this version, or was changed
  // on the way.
  function open(secret, v, blob) {
    if (!validVersion(v)) return Promise.reject(fail('bad', 'bad version'));
    return derive(secret).then(function (room) {
      var raw = fromB64(blob);
      if (raw.length < 13 + 16) throw fail('bad', 'short blob');
      return subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: utf8(room.id + ':' + v) }, room.key, raw.slice(12))
        .then(function (pt) { return new TextDecoder().decode(pt); });
    }).catch(function (e) { throw e && e.sync ? e : fail('bad', 'cannot open blob'); });
  }

  // Every error this module raises is one of ours, with a short code the app can act on.
  function fail(code, msg) { var e = new Error(msg); e.code = code; e.sync = true; return e; }

  // base: where the API lives (e.g. 'api'); getKey: returns the club key; fetchImpl: for tests.
  function client(base, getKey, fetchImpl) {
    var doFetch = fetchImpl || function (url, opts) { return fetch(url, opts); };

    function call(method, path, body) {
      var headers = { Authorization: 'Bearer ' + getKey() };
      if (body) headers['Content-Type'] = 'application/json';
      return doFetch(base + path, { method: method, headers: headers, body: body || undefined, cache: 'no-store' })
        .catch(function () { throw fail('net', 'cannot reach the game server'); })
        .then(function (res) {
          if (res.status === 401 || res.status === 403) throw fail('auth', 'the club key was not accepted');
          return res;
        });
    }

    // Is there a server here at all, and is sync set up on it? Never throws.
    function probe() {
      return doFetch(base + '/health', { cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (j) { return !!(j && j.ok === true && j.sync === true); })
        .catch(function () { return false; });
    }

    // Ask what the server holds, saying which version this phone has.
    // -> {status:'new', v, text} (anything that is not version `have`: usually newer, but older
    //    if the server lost the room and the other phone re-sent an earlier position)
    //    | {status:'same'} | {status:'none'} (the server has no such room)
    function pull(secret, have) {
      return derive(secret).then(function (room) {
        return call('GET', '/rooms/' + room.id + '?v=' + (have | 0));
      }).then(function (res) {
        if (res.status === 204) return { status: 'same' };
        if (res.status === 404) return { status: 'none' };
        if (!res.ok) throw fail('server', 'server said ' + res.status);
        return res.json().then(function (j) {
          if (!j || !validVersion(j.v) || typeof j.d !== 'string') throw fail('server', 'odd reply');
          return open(secret, j.v, j.d).then(function (text) { return { status: 'new', v: j.v, text: text }; });
        });
      });
    }

    // Store version `v`. -> {status:'ok'} | {status:'behind'} (the server already has v or newer)
    function push(secret, v, text) {
      return Promise.all([derive(secret), seal(secret, v, text)]).then(function (a) {
        return call('PUT', '/rooms/' + a[0].id, JSON.stringify({ v: v, d: a[1] }));
      }).then(function (res) {
        if (res.status === 409) return { status: 'behind' };
        if (!res.ok) throw fail('server', 'server said ' + res.status);
        return { status: 'ok' };
      });
    }

    return { probe: probe, pull: pull, push: push };
  }

  return {
    supported: supported,
    validKey: validKey,
    validSecret: validSecret,
    randomSecret: randomSecret,
    derive: derive,
    seal: seal,
    open: open,
    client: client
  };
});
