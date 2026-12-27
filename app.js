/* Sibling Showdown - screens, drawing and input. Rules live in game.js. */
(function () {
  'use strict';

  var G = window.Game;
  var Art = window.Art;
  var Guide = window.Guide;
  var Sync = window.Sync;
  var KEY = 'sibling-showdown.v1';
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var TILT = getComputedStyle(document.documentElement).getPropertyValue('--tilt').trim() || '32deg';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- tiny DOM helpers (all text goes in via textContent) ----------
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  // ---------- pieces (drawn by art.js) ----------
  function pieceEl(p, extra) {
    return h('span', { class: 'piece s' + p.side + (p.boss ? ' boss' : '') + (extra ? ' ' + extra : '') },
      Art.draw(store.chars, p.side, p.boss, 0));
  }

  // ---------- saved data ----------
  var store = loadStore();
  function loadStore() {
    var base = { name: '', key: '', keyOk: false, live: false, chars: Art.SETS[0].id, seenGuide: false, games: Object.create(null), tally: { w: 0, l: 0 } };
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && typeof saved === 'object') {
        base.name = G.cleanName(saved.name);
        base.seenGuide = saved.seenGuide === true;
        if (Sync.validKey(saved.key)) base.key = saved.key;
        base.live = saved.live === true;   // this site has answered as a game server before
        base.keyOk = saved.keyOk === true; // the game server has accepted this phone's key
        if (Art.SETS.some(function (x) { return x.id === saved.chars; })) base.chars = saved.chars;
        if (saved.games && typeof saved.games === 'object') {
          Object.keys(saved.games).forEach(function (id) {
            // Rebuild each saved game from checked fields, and keep it only if it replays cleanly.
            try {
              var r = saved.games[id];
              var game = G.decodeGame(G.encodeGame(r.game, 0)).game;
              if (game.id !== id) return;
              G.replay(game);
              base.games[id] = {
                mode: r.mode === 'local' ? 'local' : 'link', side: r.side === 1 ? 1 : 0, game: game,
                counted: r.counted === true, updated: Number(r.updated) || 0,
                // live sync: this game's own secret, the newest version the server is known to
                // have, and whether the invite has gone out yet
                room: Sync.validSecret(r.room) ? r.room : null, sent: r.sent | 0, invited: r.invited === true
              };
            } catch (e) { /* drop a damaged entry */ }
          });
        }
        if (saved.tally) base.tally = { w: saved.tally.w | 0, l: saved.tally.l | 0 };
      }
    } catch (e) { /* start fresh */ }
    return base;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private mode etc. */ }
  }

  // ---------- screen state ----------
  var ui = { screen: 'home', id: null, selCard: null, selFrom: null, ask: null, pending: null, handoff: false, modal: null };
  var seen = { id: null, n: -1 };   // last position drawn, so a new move is animated once
  var afterRender = null;

  function resetSelection() { ui.selCard = null; ui.selFrom = null; ui.ask = null; }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 3200);
  }

  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function buzz(pattern) {
    // phones only allow vibration after the person has touched the page
    var touched = !navigator.userActivation || navigator.userActivation.hasBeenActive;
    try { if (touched && navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* not supported */ }
  }

  // ---------- games ----------
  function rec() { return store.games[ui.id]; }

  function openGame(id) {
    ui.screen = 'play'; ui.id = id; ui.pending = null; ui.handoff = false; ui.modal = null;
    seen = { id: null, n: -1 };
    resetSelection();
    countResult(store.games[id]);
    if (!store.seenGuide) ui.modal = { type: 'help', page: 0 };
    render();
    syncGame(id);
  }

  function goHome() {
    ui.screen = 'home'; ui.id = null; ui.pending = null; ui.handoff = false; ui.modal = null;
    resetSelection();
    render();
  }

  function newLinkGame() {
    if (!store.name) { askName(newLinkGame); return; }
    var game = G.newGame();
    game.names[0] = store.name;
    store.games[game.id] = {
      mode: 'link', side: 0, game: game, counted: false, updated: Date.now(),
      room: syncReady() ? Sync.randomSecret() : null, sent: 0, invited: false
    };
    save();
    openGame(game.id);
  }

  function newLocalGame() {
    var game = G.newGame();
    game.names = [store.name || 'Coral', 'Teal'];
    store.games[game.id] = { mode: 'local', side: 0, game: game, counted: true, updated: Date.now() };
    save();
    openGame(game.id);
  }

  function deleteGame(id) {
    if (!window.confirm('Delete this game from this phone?')) return;
    delete store.games[id];
    save();
    render();
  }

  // Count a finished link game once in the win/loss tally.
  function countResult(r) {
    if (!r || r.mode !== 'link' || r.counted) return;
    var st = G.replay(r.game);
    if (st.winner === null) return;
    r.counted = true;
    if (st.winner === r.side) store.tally.w++; else store.tally.l++;
    save();
  }

  function sameSetup(a, b) {
    return a.first === b.first && a.cards.join() === b.cards.join();
  }

  // Take a game out of a link (or pasted text) and open it.
  // A link is only trusted to add ONE move, made by the rival. Anything bigger asks first,
  // because a link that also contains moves for this side could be somebody playing them for you.
  function importLink(text) {
    var m = /[#&?]g=([A-Za-z0-9_-]+)/.exec(text || '');
    if (!m) { toast('No game found in that link'); return false; }
    var decoded;
    try {
      decoded = G.decodeGame(m[1]);
      G.replay(decoded.game);
    } catch (e) {
      toast('That link is broken or has been messed with');
      return false;
    }
    var game = decoded.game, side = decoded.to;
    var r = store.games[game.id];
    // A link from a phone with live sync also carries the game's secret and the club key.
    var rm = /[#&?]r=([A-Za-z0-9_-]+)/.exec(text), km = /[#&?]k=([A-Za-z0-9_-]+)/.exec(text);
    var room = rm && Sync.validSecret(rm[1]) ? rm[1] : null;
    if (km) takeKey(km[1], false);

    if (!r) {
      // A brand new game: either nobody has moved, or the sender made the opening move.
      var opening = game.moves.length === 0 || (game.moves.length === 1 && game.first !== side);
      if (opening) { adopt(game, side, false, room); return true; }
      askConfirm({
        title: 'This game is already under way',
        text: 'This phone has never seen this game, and the link already has ' + game.moves.length +
          ' moves in it. If you played them in another browser, open it. If not, ask for a fresh game.',
        yes: 'Open it', no: 'Ignore it',
        onYes: function () { adopt(game, side, true, room); }
      });
      return true;
    }
    if (r.mode !== 'link') { toast('That link does not match a game on this phone'); return false; }

    var mine = G.encodeMoves(r.game.moves), theirs = G.encodeMoves(game.moves);
    var related = sameSetup(r.game, game) && (theirs.indexOf(mine) === 0 || mine.indexOf(theirs) === 0);
    if (related && room && !r.room) { r.room = room; r.invited = true; save(); }
    if (!related) {
      toast('That link does not match the game on this phone. Showing your saved game.');
    } else if (theirs.length < mine.length) {
      toast('That was an old link. Showing the latest move.');
    } else if (theirs.length > mine.length) {
      var extra = (theirs.length - mine.length) / 3;
      var rivalToMove = G.replay(r.game).turn === 1 - r.side;
      if (extra === 1 && rivalToMove) { accept(r, game, false); return true; }
      askConfirm({
        title: 'Hold on',
        text: 'This link has ' + extra + ' moves this phone has not seen, and some of them are yours. ' +
          'If you played them in another browser, accept. If not, somebody has been moving your pieces.',
        yes: 'Accept them', no: 'Keep my game',
        onYes: function () { accept(r, game, true); },
        onNo: function () { openGame(game.id); }
      });
      return true;
    } else {
      takeRivalName(r, game);
      save();
    }
    openGame(game.id);
    return true;
  }

  function takeRivalName(r, game) {
    var other = 1 - r.side;
    if (game.names[other]) r.game.names[other] = game.names[other];
  }

  // Save a game this phone has not seen before. A game that arrived part-played never counts in the tally.
  function adopt(game, side, unverified, room) {
    var hint = game.names[side];
    game.names[side] = store.name;
    var r = store.games[game.id] = {
      mode: 'link', side: side, game: game, counted: unverified, updated: Date.now(),
      room: room || null, sent: 0, invited: true
    };
    save();
    openGame(game.id);
    if (!store.name) {
      // The link may suggest a name for this side, but the player confirms it: a link never sets it.
      askName(function () {
        r.game.names[r.side] = store.name;
        save();
        if (!store.seenGuide) ui.modal = { type: 'help', page: 0 };
        render();
      }, hint);
    }
  }

  function accept(r, game, unverified) {
    r.game.moves = game.moves;
    r.updated = Date.now();
    if (unverified) r.counted = true;
    takeRivalName(r, game);
    if (store.name) r.game.names[r.side] = store.name;
    save();
    openGame(game.id);
  }

  function linkFor(r) {
    var url = location.origin + location.pathname + '#g=' + G.encodeGame(r.game, 1 - r.side);
    // Everything after the # stays on the two phones: browsers never send it to a server.
    // The game's secret and the club key ride along only until the rival has made a move:
    // by then their phone has both, and later links have no need to carry them around.
    var n = r.game.moves.length;
    var rivalHasMoved = n >= 2 || (n === 1 && r.game.first !== r.side);
    if (r.room && store.key && !rivalHasMoved) url += '&r=' + r.room + '&k=' + store.key;
    return url;
  }

  function shareText(r) {
    var st = G.replay(r.game);
    var me = r.game.names[r.side] || 'Your sibling';
    var line;
    if (st.winner === r.side) {
      line = pick([
        'GAME OVER. ' + me + ' wins. Screenshot this. 🏆',
        me + ' just ended you. Tap to see how. 💀',
        'That is a win for ' + me + '. Tell Mom. 🏆'
      ]);
    } else if (st.n === 0 || (st.n === 1 && r.side === 0)) {
      line = me + ' challenges you to Sibling Showdown. Tap to get wrecked 👇';
    } else if (st.last && st.last.captured) {
      line = pick([
        me + ' just flattened one of your sidekicks. 💀 Your move.',
        'One less sidekick for you. Your move. 😘',
        me + ' is taking your stuff again. Your move. 😈'
      ]);
    } else {
      line = pick([
        me + ' moved. Take your time, it will not help. 😘',
        'Your move. Try not to cry.',
        'Tick tock. ' + me + ' is waiting. ⏰',
        "Mom's favourite just made a move. Your turn.",
        me + ' moved. Bet you did not see that coming. 👀'
      ]);
    }
    return line + '\n' + linkFor(r);
  }

  function sendLink() {
    var r = rec();
    if (!r.invited) { r.invited = true; save(); render(); }
    var text = shareText(r);
    function viaWhatsApp() {
      try { window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener'); }
      catch (e) { showLink(linkFor(rec())); }
    }
    if (navigator.share) {
      navigator.share({ text: text }).catch(function (e) {
        if (!e || e.name !== 'AbortError') viaWhatsApp();
      });
    } else viaWhatsApp();
  }

  function copyLink() {
    var url = linkFor(rec());
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, function () { showLink(url); });
    } else showLink(url);
  }
  function showLink(url) { ui.modal = { type: 'link', url: url }; render(); }

  // ---------- live sync (optional) ----------
  // Only on a site that offers the rooms API, and only once this phone has the club key.
  // Everything else falls back to links, so a server outage never blocks a game.
  var net = { ready: false, err: null, busy: Object.create(null), refused: Object.create(null), ticks: 0 };
  var api = Sync.supported() ? Sync.client('api', function () { return store.key; }) : null;

  function syncReady() { return !!(api && net.ready && store.key); }
  function isSynced(r) { return !!(r && r.mode === 'link' && r.room && syncReady()); }

  // The club key arrives in a pairing link or an invite. A key the game server has accepted is
  // never replaced silently. One that has never worked, or has stopped working, is: so a junk
  // key from a stray link cannot lock this phone out, and a changed key reaches it with the
  // next invite.
  function takeKey(k, asked) {
    if (!api || !Sync.validKey(k) || k === store.key) return;
    function use() { store.key = k; store.keyOk = false; net.err = null; save(); }
    if (!store.key || !store.keyOk) {
      use();
      if (asked) toast('This phone is paired. New games sync by themselves.');
      syncAll();
      return;
    }
    if (!asked) return;
    askConfirm({
      title: 'Switch to a new club key?',
      text: 'This link carries a different key for the game server than the one on this phone. Only switch if whoever runs the server just sent it to you.',
      yes: 'Switch', no: 'Keep mine',
      onYes: function () { use(); render(); toast('Key switched'); syncAll(); }
    });
  }

  // Bring one game in line with the server: send ours if it is newer, otherwise ask for theirs.
  function syncGame(id) {
    var r = store.games[id];
    if (!isSynced(r) || net.busy[id]) return;
    net.busy[id] = true;
    var v = r.game.moves.length + 1;
    var job = (r.sent | 0) < v
      ? api.push(r.room, v, G.encodeGame(r.game, 0)).then(function (res) {
          if (res.status === 'ok') { markSent(id, v); return null; }
          return api.pull(r.room, 0);            // the server has this or newer: look at it
        })
      : api.pull(r.room, v);
    job.then(function (res) {
      net.err = null;
      if (!store.keyOk) { store.keyOk = true; save(); }        // the server took this phone's key
      if (res && res.status === 'new') merge(id, res.text);
      else if (res && res.status === 'none') markSent(id, 0);   // the server forgot the room: send it again
    }).catch(function (e) {
      var first = !net.err;
      net.err = (e && e.code) || 'net';
      if (net.err === 'auth' && store.keyOk) { store.keyOk = false; save(); }
      if (first && ui.screen === 'play' && ui.id === id && !ui.modal && !ui.pending) render();
    }).then(function () { delete net.busy[id]; });
  }

  function markSent(id, v) {
    var r = store.games[id];
    if (!r || (r.sent | 0) === v) return;
    r.sent = v; save();
    if (ui.screen === 'play' && ui.id === id && !ui.modal && !ui.pending) render();
  }

  // What the server holds was sealed with this game's secret, so it came from one of the two
  // phones. It still gets the same treatment as a link: one new rival move is taken, more asks.
  function merge(id, text) {
    var r = store.games[id], game;
    if (!r) return;
    try { game = G.decodeGame(text).game; G.replay(game); } catch (e) { return; }
    if (game.id !== r.game.id || !sameSetup(r.game, game)) return;
    var mine = G.encodeMoves(r.game.moves), theirs = G.encodeMoves(game.moves);
    if (theirs === mine) { takeRivalName(r, game); markSent(id, r.game.moves.length + 1); return; }
    if (mine.indexOf(theirs) === 0) { markSent(id, 0); return; }          // server is behind us
    if (theirs.indexOf(mine) !== 0) return;                               // a different line of play
    var extra = (theirs.length - mine.length) / 3;
    var watching = ui.screen === 'play' && ui.id === id;
    if (extra === 1 && G.replay(r.game).turn === 1 - r.side) {
      r.game.moves = game.moves;
      r.updated = Date.now();
      r.sent = r.game.moves.length + 1;
      takeRivalName(r, game);
      save();
      countResult(r);
      buzz([30, 40, 30]);
      if (!watching) toast((r.game.names[1 - r.side] || 'Your sibling') + ' made a move');
      if (!ui.modal && (watching || ui.screen === 'home')) render();
      return;
    }
    if (!watching || ui.modal || net.refused[id] === theirs) return;
    askConfirm({
      title: 'Hold on',
      text: 'The game server has ' + extra + ' moves this phone has not seen, and some of them are yours. ' +
        'If you played them in another browser, accept. If not, somebody has been moving your pieces.',
      yes: 'Accept them', no: 'Keep my game',
      onYes: function () { r.sent = game.moves.length + 1; accept(r, game, true); },
      onNo: function () { net.refused[id] = theirs; render(); }
    });
  }

  function syncAll() {
    Object.keys(store.games)
      .sort(function (a, b) { return (store.games[b].updated || 0) - (store.games[a].updated || 0); })
      .slice(0, 5).forEach(syncGame);
  }

  // While the page is on screen: the open game every 3 seconds, the home list every 12.
  function tick() {
    if (!syncReady() || document.hidden) return;
    net.ticks++;
    // A key the server refuses will not start working by asking more often: every 30 s is plenty.
    if (net.err === 'auth' && net.ticks % 10 !== 0) return;
    if (ui.screen === 'play') {
      var r = rec();
      if (!isSynced(r)) return;
      var st = G.replay(r.game);
      var nothingToDo = (r.sent | 0) > st.n && (st.winner !== null || st.turn === r.side);
      if (!nothingToDo) syncGame(ui.id);
    } else if (net.ticks % 4 === 1) syncAll();
  }

  function startSync() {
    if (!api) return;
    setInterval(tick, 3000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { net.ticks = 0; tick(); } });
    // A site that has answered as a game server once is trusted to be one next time too, so
    // being offline at start-up does not switch sync off for the whole visit.
    net.ready = store.live;
    if (net.ready) { syncAll(); return; }
    api.probe().then(function (ok) {
      if (!ok) return;
      net.ready = true; store.live = true; save();
      if (!ui.modal) render();
      syncAll();
    });
  }

  // ---------- playing ----------
  function commit(move) {
    var r = rec();
    r.game.moves.push(move);
    r.updated = Date.now();
    save();
    countResult(r);
  }

  function doMove(move) {
    var r = rec();
    resetSelection();
    if (r.mode === 'local') {
      commit(move);
      ui.handoff = G.replay(r.game).winner === null;
    } else {
      ui.pending = move;
    }
    render();
  }

  function onCard(card) {
    var st = G.replay(rec().game);
    var legal = G.legalMoves(st);
    if (!legal.length) { doMove({ card: card, from: -1, to: -1 }); return; }
    if (ui.ask) {
      var from = ui.ask.from, to = ui.ask.to;
      if (legal.some(function (l) { return l.card === card && l.from === from && l.to === to; })) {
        doMove({ card: card, from: from, to: to });
        return;
      }
      ui.ask = null;
    }
    ui.selCard = ui.selCard === card ? null : card;
    render();
  }

  function onCell(i) {
    var st = G.replay(rec().game);
    var piece = st.board[i];
    ui.ask = null;
    if (piece && piece.side === st.turn) {
      ui.selFrom = ui.selFrom === i ? null : i;
      buzz(8);
      render();
      return;
    }
    if (ui.selFrom === null) return;
    var opts = G.legalMoves(st).filter(function (l) {
      return l.from === ui.selFrom && l.to === i && (ui.selCard === null || l.card === ui.selCard);
    });
    if (opts.length === 1) doMove(opts[0]);
    else if (opts.length > 1) {
      ui.ask = { from: ui.selFrom, to: i };
      toast('Both cards can do that. Tap the card you want to use.');
      render();
    }
  }

  // ---------- motion ----------
  function domIndex(i, viewer) {
    var x = i % 5, y = Math.floor(i / 5);
    return viewer === 0 ? (4 - y) * 5 + x : y * 5 + (4 - x);
  }

  // Slide the piece that just moved from its old square with a hop, and pop the captured one.
  function animateMove(view, shown, viewer) {
    var last = shown.last;
    if (calm || !last || last.from < 0) return;
    var cells = view.querySelectorAll('.cell');
    var fromCell = cells[domIndex(last.from, viewer)], toCell = cells[domIndex(last.to, viewer)];
    var piece = toCell && toCell.querySelector('.piece');
    if (!piece || !piece.animate) return;
    var dx = fromCell.offsetLeft - toCell.offsetLeft, dy = fromCell.offsetTop - toCell.offsetTop;
    var up = ' rotateX(-' + TILT + ')';
    var hop = Math.max(18, toCell.offsetWidth * 0.5);
    var timing = { duration: 480, easing: 'cubic-bezier(.3,.1,.3,1)' };
    piece.animate([
      { transform: 'translate3d(' + dx + 'px,' + dy + 'px,0)' + up },
      { transform: 'translate3d(' + dx / 2 + 'px,' + dy / 2 + 'px,' + hop + 'px)' + up, offset: 0.5 },
      { transform: 'translate3d(0,0,0)' + up }
    ], timing);
    var shadow = toCell.querySelector('.shadow');
    if (shadow) {
      shadow.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1)' },
        { transform: 'translate(' + dx / 2 + 'px,' + dy / 2 + 'px) scale(.6)', offset: 0.5 },
        { transform: 'translate(0,0) scale(1)' }
      ], timing);
    }
    if (last.captured) {
      var ghost = pieceEl(last.captured, 'ghost');
      toCell.appendChild(ghost);
      var gone = ghost.animate([
        { transform: 'translate3d(0,0,0)' + up, opacity: 1 },
        { transform: 'translate3d(0,0,0)' + up, opacity: 1, offset: 0.5 },
        { transform: 'translate3d(0,0,' + hop * 1.6 + 'px)' + up + ' rotateZ(50deg) scale(.3)', opacity: 0 }
      ], { duration: 820, easing: 'ease-out' });
      gone.onfinish = gone.oncancel = function () { ghost.remove(); };
      buzz([18, 40, 30]);
    } else {
      buzz(12);
    }
  }

  function confetti() {
    if (calm) return;
    var box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    var colors = ['#e8503a', '#3a7be8', '#ffd23f', '#fffdf6', '#3b2a1a'];
    for (var i = 0; i < 46; i++) {
      var bit = h('i');
      bit.style.left = Math.random() * 100 + '%';
      bit.style.background = pick(colors);
      bit.style.animationDelay = Math.random() * 0.5 + 's';
      bit.style.animationDuration = 1.7 + Math.random() * 1.5 + 's';
      bit.style.setProperty('--spin', Math.round(Math.random() * 900 - 450) + 'deg');
      bit.style.setProperty('--drift', Math.round(Math.random() * 140 - 70) + 'px');
      box.appendChild(bit);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 3800);
  }

  // ---------- views ----------
  function cardEl(card, owner, viewer, o) {
    o = o || {};
    var def = G.CARDS[card];
    var up = owner === viewer; // forwards points up for the viewer's own cards
    var grid = h('div', { class: 'grid5', 'aria-hidden': 'true' });
    for (var r = 0; r < 5; r++) {
      for (var c = 0; c < 5; c++) {
        var dx = up ? c - 2 : 2 - c, dy = up ? 2 - r : r - 2;
        var cls = 'g';
        if (dx === 0 && dy === 0) cls += ' me';
        else if (def.moves.some(function (m) { return m[0] === dx && m[1] === dy; })) cls += ' mv';
        grid.appendChild(h('i', { class: cls }));
      }
    }
    var cls2 = 'card s' + owner + (o.spare ? ' spare' : '') + (o.selected ? ' sel' : '') +
      (o.ask ? ' ask' : '') + (o.onclick ? ' tap' : '') + (o.arrive ? ' arrive' : '');
    return h(o.onclick ? 'button' : 'div', {
      class: cls2, onclick: o.onclick, type: o.onclick ? 'button' : null,
      'aria-label': def.name + (o.spare ? ' (comes to this side next)' : ''), 'aria-pressed': o.onclick ? String(!!o.selected) : null
    },
      o.spare ? h('span', { class: 'next', text: 'NEXT' }) : null,
      h('span', { class: 'nm' }, h('span', { class: 'ic', text: def.icon }), ' ' + def.name),
      grid);
  }

  function handRow(side, shown, viewer, canTap, askCards, fresh) {
    var row = h('div', { class: 'hand' + (side === viewer ? ' mine' : ' theirs') });
    var last = shown.last;
    shown.hands[side].forEach(function (card) {
      row.appendChild(cardEl(card, side, viewer, {
        selected: canTap && ui.selCard === card,
        ask: canTap && askCards.indexOf(card) >= 0,
        arrive: fresh && last && last.side === side && last.took === card,
        onclick: canTap ? function () { onCard(card); } : null
      }));
    });
    if (shown.turn === side) row.appendChild(cardEl(shown.spare, side, viewer, { spare: true, arrive: fresh && !!last }));
    else row.appendChild(h('div', { class: 'card empty' }));
    return row;
  }

  function boardEl(shown, viewer, canTap, targets) {
    var board = h('div', { class: 'board' });
    for (var row = 0; row < 5; row++) {
      for (var col = 0; col < 5; col++) {
        var x = viewer === 0 ? col : 4 - col;
        var y = viewer === 0 ? 4 - row : row;
        var i = y * 5 + x;
        var p = shown.board[i];
        var cls = 'cell' + ((row + col) % 2 ? ' alt' : '');
        if (i === G.HOME[0]) cls += ' home s0';
        if (i === G.HOME[1]) cls += ' home s1';
        if (shown.last && shown.last.from === i) cls += ' lastfrom';
        if (shown.last && shown.last.to === i) cls += ' lastto';
        if (canTap && ui.selFrom === i) cls += ' sel';
        if (canTap && p && p.side === shown.turn) cls += ' mine';
        var isTarget = targets.indexOf(i) >= 0;
        if (isTarget) cls += p ? ' target hit' : ' target';
        var label = 'Row ' + (row + 1) + ', column ' + (col + 1) +
          (p ? ', ' + (p.side === viewer ? 'your ' : 'rival ') + (p.boss ? 'boss' : 'sidekick') : '') +
          (isTarget ? ', can move here' : '');
        var cell = h('button', {
          class: cls, type: 'button', 'aria-label': label, disabled: !canTap,
          onclick: (function (idx) { return function () { onCell(idx); }; })(i)
        });
        if (p) { cell.appendChild(h('span', { class: 'shadow' })); cell.appendChild(pieceEl(p)); }
        board.appendChild(cell);
      }
    }
    return board;
  }

  function winLine(st, viewer, r) {
    var winnerName = nameOf(r, st.winner, viewer);
    var loserName = nameOf(r, 1 - st.winner, viewer);
    var how = st.winType === 'ko' ? 'knocked out the boss' : 'marched into ' + possessive(loserName) + ' room';
    if (r.mode === 'link') {
      return st.winner === viewer ? '🏆 You win! You ' + how + '.' : '💀 ' + winnerName + ' wins. They ' + how.replace(possessive(loserName), 'your') + '.';
    }
    return '🏆 ' + winnerName + ' wins! They ' + how + '.';
  }

  function possessive(n) { return n === 'You' ? 'your' : n + "'s"; }

  function nameOf(r, side, viewer) {
    if (r.mode === 'link' && side === viewer) return 'You';
    return r.game.names[side] || (r.mode === 'link' ? 'Your sibling' : (side === 0 ? 'Coral' : 'Teal'));
  }

  function playView() {
    var r = rec();
    var base = G.replay(r.game);
    var shown = ui.pending ? G.applyMove(base, ui.pending) : base;
    var local = r.mode === 'local';
    var viewer = local ? (base.winner !== null ? base.winner : base.turn) : r.side;
    var rival = 1 - viewer;
    var over = base.winner !== null;
    var drawn = !over && base.n >= G.MAX_MOVES;
    var myTurn = !over && !drawn && !ui.pending && !ui.handoff && (local || base.turn === viewer);
    var legal = myTurn ? G.legalMoves(base) : [];
    var mustPass = myTurn && legal.length === 0;

    // Is this a position we have not drawn yet? If so, animate the move that led to it.
    var fresh = false;
    if (!ui.handoff) {
      fresh = shown.n > 0 && (seen.id !== r.game.id || shown.n > seen.n);
      seen = { id: r.game.id, n: shown.n };
    }

    var targets = [];
    if (myTurn && ui.selFrom !== null) {
      legal.forEach(function (l) {
        if (l.from === ui.selFrom && (ui.selCard === null || l.card === ui.selCard) && targets.indexOf(l.to) < 0) targets.push(l.to);
      });
    }
    var askCards = [];
    if (myTurn && ui.ask) {
      legal.forEach(function (l) { if (l.from === ui.ask.from && l.to === ui.ask.to) askCards.push(l.card); });
    }

    var rivalName = nameOf(r, rival, viewer), myName = nameOf(r, viewer, viewer);
    var live = isSynced(r) && r.invited;   // moves travel by themselves: no link needed per move
    var status, buttons = [];
    if (over) {
      status = winLine(base, viewer, r);
      if (!local && base.winner === viewer) buttons.push(h('button', { class: 'btn', type: 'button', onclick: sendLink, text: 'Send the bad news' }));
      buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: local ? newLocalGame : newLinkGame, text: 'Rematch' }));
    } else if (drawn) {
      status = base.n + ' moves and nobody won. Call it a draw!';
      buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: local ? newLocalGame : newLinkGame, text: 'Rematch' }));
    } else if (ui.pending) {
      status = shown.winner !== null ? 'That wins the game! Lock it in?' : 'Happy with that move?';
      buttons.push(h('button', { class: 'btn', type: 'button', text: 'Undo', onclick: function () { ui.pending = null; render(); } }));
      buttons.push(h('button', {
        class: 'btn primary', type: 'button', text: live ? 'Lock in' : 'Lock in & send',
        onclick: function () {
          var mv = ui.pending; ui.pending = null; commit(mv); render();
          syncGame(r.game.id);
          if (!live) sendLink();
        }
      }));
    } else if (myTurn) {
      status = mustPass ? 'No move possible. Tap one of your cards to give it up.'
        : (local ? myName + "'s turn. " : 'Your turn. ') + 'Tap a piece, then where it goes.';
    } else if (!local) {
      if (base.n === 0 && !live) status = 'Coin flip says ' + rivalName + ' goes first. Send the challenge!';
      else if (!live) status = 'Waiting for ' + rivalName + '…';
      else if ((r.sent | 0) > base.n) status = 'Waiting for ' + rivalName + '… Their move will pop up here by itself.';
      else if (net.err) status = 'Your move has not reached the game server yet. Still trying, or tap Nudge to send it as a link.';
      else status = 'Sending your move…';
      buttons.push(h('button', { class: 'btn', type: 'button', onclick: copyLink, text: 'Copy link' }));
      buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: sendLink, text: live ? 'Nudge them' : (base.n === 0 ? 'Send challenge' : 'Send link again') }));
    } else {
      status = '';
    }

    var view = h('section', { class: 'play' },
      h('header', { class: 'bar' },
        h('button', { class: 'icon', type: 'button', 'aria-label': 'Back to home', onclick: goHome, text: '‹' }),
        h('div', { class: 'who' },
          h('span', { class: 'chip s' + viewer, text: myName }), ' vs ',
          h('span', { class: 'chip s' + rival, text: rivalName })),
        h('button', { class: 'icon', type: 'button', 'aria-label': 'How to play', onclick: function () { ui.modal = { type: 'help', page: 0 }; render(); }, text: '?' })),
      handRow(rival, shown, viewer, false, [], fresh),
      h('div', { class: 'boardwrap' }, h('div', { class: 'stage' }, boardEl(shown, viewer, myTurn && !mustPass, targets))),
      handRow(viewer, shown, viewer, myTurn, askCards, fresh),
      h('footer', { class: 'actions' },
        h('p', { class: 'status' + (over ? ' big' : ''), role: 'status', text: status }),
        buttons.length ? h('div', { class: 'btns' }, buttons) : null));

    if (ui.handoff) {
      var nextName = nameOf(r, base.turn, viewer);
      view.appendChild(h('div', { class: 'overlay' },
        h('div', { class: 'sheet' },
          h('h2', { text: 'Pass the phone to ' + nextName }),
          h('p', { text: 'No peeking at the screen on the way.' }),
          h('button', {
            class: 'btn primary', type: 'button', text: "I'm " + nextName + ', go',
            onclick: function () { ui.handoff = false; seen = { id: null, n: -1 }; render(); }
          }))));
    }

    if (fresh) {
      afterRender = function () {
        animateMove(view, shown, viewer);
        if (shown.winner !== null && !ui.pending && (local || shown.winner === viewer)) confetti();
      };
    }
    return view;
  }

  function gameSummary(r) {
    var st;
    try { st = G.replay(r.game); } catch (e) { return null; }
    var rival = r.mode === 'link' ? (r.game.names[1 - r.side] || 'Your sibling') : 'Pass & play';
    var state, hot = false;
    if (st.winner !== null) state = r.mode === 'link' ? (st.winner === r.side ? 'You won' : 'You lost') : 'Finished';
    else if (r.mode === 'local') state = 'In progress';
    else if (st.turn === r.side) { state = 'Your move'; hot = true; }
    else state = 'Waiting';
    return { rival: rival, state: state, hot: hot, over: st.winner !== null };
  }

  function homeView() {
    var ids = Object.keys(store.games).sort(function (a, b) { return (store.games[b].updated || 0) - (store.games[a].updated || 0); });
    var list = [];
    ids.forEach(function (id) {
      var r = store.games[id], sum = gameSummary(r);
      if (!sum) return;
      list.push(h('li', null,
        h('button', { class: 'game', type: 'button', onclick: function () { openGame(id); } },
          h('span', { class: 'gname', text: r.mode === 'link' ? 'vs ' + sum.rival : sum.rival }),
          h('span', { class: 'gstate' + (sum.hot ? ' hot' : ''), text: sum.state })),
        h('button', { class: 'icon small', type: 'button', 'aria-label': 'Delete game', onclick: function () { deleteGame(id); }, text: '✕' })));
    });

    return h('section', { class: 'home' },
      h('div', { class: 'hero' },
        h('div', { class: 'logo', 'aria-hidden': 'true' },
          h('span', { class: 'mascot a' }, Art.draw(store.chars, 0, true, 1)),
          h('span', { class: 'bolt', text: '⚡' }),
          h('span', { class: 'mascot b' }, Art.draw(store.chars, 1, true, -1))),
        h('h1', { text: 'Sibling Showdown' }),
        h('p', { class: 'tag', text: 'Settle it like siblings. One move at a time.' })),
      h('label', { class: 'field' }, h('span', { text: 'Your name' }),
        h('input', {
          id: 'name', type: 'text', maxlength: '14', autocomplete: 'off', placeholder: 'e.g. Sam', value: store.name,
          oninput: function (e) { store.name = G.cleanName(e.target.value); save(); }
        })),
      h('fieldset', { class: 'chars' },
        h('legend', { text: 'Characters on this phone' }),
        h('div', { class: 'picks' }, Art.SETS.map(function (set, i) {
          return h('button', {
            class: 'pick', type: 'button', 'aria-pressed': String(store.chars === set.id),
            onclick: function () { store.chars = set.id; save(); render(); }
          }, Art.draw(set.id, i % 2, true, 0), h('span', { text: set.name }));
        }))),
      h('button', { class: 'btn primary big', type: 'button', onclick: newLinkGame, text: 'Challenge your sibling' }),
      h('button', { class: 'btn big', type: 'button', onclick: newLocalGame, text: 'Pass & play on this phone' }),
      list.length ? h('div', { class: 'games' },
        h('h2', { text: 'Your games' }),
        h('ul', null, list)) : null,
      h('p', { class: 'tally' }, 'Wins ', h('b', { text: String(store.tally.w) }), ' · Losses ', h('b', { text: String(store.tally.l) })),
      syncReady() ? h('p', { class: 'live', text: '⚡ Live moves are on: send one invite, the rest arrive by themselves.' }) : null,
      h('div', { class: 'links' },
        h('button', { class: 'link', type: 'button', onclick: function () { ui.modal = { type: 'help', page: 0 }; render(); }, text: 'How to play' }),
        h('button', { class: 'link', type: 'button', onclick: function () { ui.modal = { type: 'paste' }; render(); }, text: 'Open a move link' })));
  }

  function closeModal() { ui.modal = null; render(); }
  function closeGuide() { store.seenGuide = true; save(); closeModal(); }

  function askName(then, hint) { ui.modal = { type: 'name', then: then, hint: G.cleanName(hint) }; render(); }
  function askConfirm(q) { q.type = 'confirm'; ui.modal = q; render(); }

  function modalView() {
    var m = ui.modal, body;
    if (m.type === 'help') {
      var pages = Guide.pages(store.chars);
      var i = Math.max(0, Math.min(pages.length - 1, m.page | 0));
      var pg = pages[i], isLast = i === pages.length - 1;
      if (pg.scene) pg.scene.setAttribute('aria-hidden', 'true');
      body = [
        h('div', { class: 'ghead' },
          pg.step ? h('span', { class: 'gnum', text: String(pg.step) }) : null,
          h('h2', { text: pg.title })),
        pg.scene,
        pg.text ? h('p', { class: 'gtext', text: pg.text }) : null,
        pg.list ? h('ul', { class: 'glist' }, pg.list.map(function (it) {
          return h('li', null, h('b', { text: it[0] }), h('span', { text: it[1] }));
        })) : null,
        h('div', { class: 'gdots', role: 'img', 'aria-label': 'Page ' + (i + 1) + ' of ' + pages.length },
          pages.map(function (_, n) { return h('i', { class: n === i ? 'on' : null }); })),
        h('div', { class: 'btns' },
          h('button', {
            class: 'btn', type: 'button', text: i === 0 ? 'Skip' : 'Back',
            onclick: function () { if (i === 0) closeGuide(); else { m.page = i - 1; render(); } }
          }),
          h('button', {
            class: 'btn primary', type: 'button', text: isLast ? "Let's play" : 'Next',
            onclick: function () { if (isLast) closeGuide(); else { m.page = i + 1; render(); } }
          }))
      ];
    } else if (m.type === 'name') {
      var input = h('input', { type: 'text', maxlength: '14', placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'off', value: m.hint || null });
      var go = function () {
        var n = G.cleanName(input.value);
        if (!n) { input.focus(); return; }
        store.name = n; save(); ui.modal = null;
        if (m.then) m.then(); else render();
      };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
      body = [h('h2', { text: 'Who are you?' }), h('p', { text: 'Your sibling will see this name.' }), input,
        h('button', { class: 'btn primary', type: 'button', onclick: go, text: 'Continue' })];
      setTimeout(function () { input.focus(); }, 50);
    } else if (m.type === 'paste') {
      var box = h('input', { type: 'text', placeholder: 'Paste the link here', 'aria-label': 'Move link', inputmode: 'url', autocomplete: 'off' });
      var open = function () { if (importLink(box.value)) return; box.focus(); };
      body = [h('h2', { text: 'Open a move link' }),
        h('p', { text: 'If tapping the link opened a different browser, copy it and paste it here instead.' }), box,
        h('div', { class: 'btns' },
          h('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Cancel' }),
          h('button', { class: 'btn primary', type: 'button', onclick: open, text: 'Open' }))];
    } else if (m.type === 'confirm') {
      body = [h('h2', { text: m.title }), h('p', { text: m.text }),
        h('div', { class: 'btns' },
          h('button', { class: 'btn', type: 'button', text: m.no, onclick: function () { ui.modal = null; if (m.onNo) m.onNo(); else render(); } }),
          h('button', { class: 'btn primary', type: 'button', text: m.yes, onclick: function () { ui.modal = null; m.onYes(); } }))];
    } else if (m.type === 'link') {
      var out = h('input', { type: 'text', readonly: true, value: m.url, 'aria-label': 'Game link', onfocus: function (e) { e.target.select(); } });
      body = [h('h2', { text: 'Copy this link' }), out,
        h('button', { class: 'btn primary', type: 'button', onclick: closeModal, text: 'Done' })];
    }
    return h('div', { class: 'overlay', onclick: function (e) {
        if (e.target !== e.currentTarget || m.type === 'name' || m.type === 'confirm') return;
        if (m.type === 'help') closeGuide(); else closeModal();
      }
    },
      h('div', { class: 'sheet' + (m.type === 'help' ? ' guide' : ''), role: 'dialog', 'aria-modal': 'true' }, body));
  }

  function render() {
    var view;
    afterRender = null;
    if (ui.screen === 'play' && rec()) view = playView();
    else { ui.screen = 'home'; view = homeView(); }
    app.replaceChildren(view);
    if (ui.modal) app.appendChild(modalView());
    if (afterRender) { var run = afterRender; afterRender = null; run(); }
  }

  // ---------- start-up ----------
  function readHash() {
    var hash = location.hash;
    if (!/[#&][gk]=/.test(hash)) return false;
    // Take the game (and any keys) out of the address bar straight away.
    history.replaceState(null, '', location.pathname + location.search);
    if (/[#&]g=/.test(hash)) return importLink(hash);
    // A pairing link: just the club key, sent once by whoever runs the game server.
    var km = /[#&]k=([A-Za-z0-9_-]+)/.exec(hash);
    render();
    if (km) takeKey(km[1], true);
    return true;
  }

  window.addEventListener('hashchange', readHash);
  if (!readHash()) render();
  startSync();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
  }
})();
