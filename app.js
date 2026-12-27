/* Sibling Showdown - screens and input. Rules live in game.js. */
(function () {
  'use strict';

  var G = window.Game;
  var KEY = 'sibling-showdown.v1';
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  // ---------- tiny DOM helper (all text goes in via textContent) ----------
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

  // ---------- saved data ----------
  var store = loadStore();
  function loadStore() {
    var base = { name: '', games: {}, tally: { w: 0, l: 0 } };
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && typeof saved === 'object') {
        base.name = G.cleanName(saved.name);
        if (saved.games && typeof saved.games === 'object') base.games = saved.games;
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

  function resetSelection() { ui.selCard = null; ui.selFrom = null; ui.ask = null; }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 3200);
  }

  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  // ---------- games ----------
  function rec() { return store.games[ui.id]; }

  function openGame(id) {
    ui.screen = 'play'; ui.id = id; ui.pending = null; ui.handoff = false; ui.modal = null;
    resetSelection();
    countResult(store.games[id]);
    render();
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
    store.games[game.id] = { mode: 'link', side: 0, game: game, counted: false, updated: Date.now() };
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
    var game = decoded.game;
    var r = store.games[game.id];
    if (!r) {
      r = store.games[game.id] = { mode: 'link', side: decoded.to, game: game, counted: false, updated: Date.now() };
    } else if (r.mode !== 'link') {
      toast('That link does not match a game on this phone');
      return false;
    } else {
      var mine = G.encodeMoves(r.game.moves), theirs = G.encodeMoves(game.moves);
      var related = sameSetup(r.game, game) && (theirs.indexOf(mine) === 0 || mine.indexOf(theirs) === 0);
      if (!related) {
        toast('That link does not match the game on this phone. Showing your saved game.');
      } else if (theirs.length > mine.length) {
        r.game.moves = game.moves;
        r.updated = Date.now();
      } else if (theirs.length < mine.length) {
        toast('That was an old link. Showing the latest move.');
      }
      var other = 1 - r.side;
      if (game.names[other]) r.game.names[other] = game.names[other];
    }
    if (store.name) r.game.names[r.side] = store.name;
    else if (r.game.names[r.side]) store.name = r.game.names[r.side];
    save();
    openGame(game.id);
    if (!store.name) askName(function () { r.game.names[r.side] = store.name; save(); render(); });
    return true;
  }

  function linkFor(r) {
    return location.origin + location.pathname + '#g=' + G.encodeGame(r.game, 1 - r.side);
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
        me + ' just flattened one of your socks. 🧦💀 Your move.',
        'One less sock for you. Your move. 😘',
        me + ' is taking your stuff again. Your move. 🧦'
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
    var text = shareText(rec());
    function viaWhatsApp() { window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank'); }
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
      (o.ask ? ' ask' : '') + (o.onclick ? ' tap' : '');
    return h(o.onclick ? 'button' : 'div', {
      class: cls2, onclick: o.onclick, type: o.onclick ? 'button' : null,
      'aria-label': def.name + (o.spare ? ' (comes to this side next)' : ''), 'aria-pressed': o.onclick ? String(!!o.selected) : null
    },
      o.spare ? h('span', { class: 'next', text: 'NEXT' }) : null,
      h('span', { class: 'nm' }, h('span', { class: 'ic', text: def.icon }), ' ' + def.name),
      grid);
  }

  function handRow(side, shown, viewer, canTap, askCards) {
    var row = h('div', { class: 'hand' + (side === viewer ? ' mine' : ' theirs') });
    shown.hands[side].forEach(function (card) {
      row.appendChild(cardEl(card, side, viewer, {
        selected: canTap && ui.selCard === card,
        ask: canTap && askCards.indexOf(card) >= 0,
        onclick: canTap ? function () { onCard(card); } : null
      }));
    });
    if (shown.turn === side) row.appendChild(cardEl(shown.spare, side, viewer, { spare: true }));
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
        if (i === G.HOME[0]) cls += ' home h0';
        if (i === G.HOME[1]) cls += ' home h1';
        if (shown.last && shown.last.from === i) cls += ' lastfrom';
        if (shown.last && shown.last.to === i) cls += ' lastto';
        if (canTap && ui.selFrom === i) cls += ' sel';
        var isTarget = targets.indexOf(i) >= 0;
        if (isTarget) cls += p ? ' target hit' : ' target';
        var label = 'Row ' + (row + 1) + ', column ' + (col + 1) +
          (p ? ', ' + (p.side === viewer ? 'your ' : 'rival ') + (p.boss ? 'boss' : 'sock') : '') +
          (isTarget ? ', can move here' : '');
        var cell = h('button', {
          class: cls, type: 'button', 'aria-label': label, disabled: !canTap,
          onclick: (function (idx) { return function () { onCell(idx); }; })(i)
        });
        if (p) cell.appendChild(h('span', { class: 'piece s' + p.side + (p.boss ? ' boss' : ''), text: p.boss ? '👑' : '🧦' }));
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
    var myTurn = !over && !ui.pending && !ui.handoff && (local || base.turn === viewer);
    var legal = myTurn ? G.legalMoves(base) : [];
    var mustPass = myTurn && legal.length === 0;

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
    var status, buttons = [];
    if (over) {
      status = winLine(base, viewer, r);
      if (!local && base.winner === viewer) buttons.push(h('button', { class: 'btn', type: 'button', onclick: sendLink, text: 'Send the bad news' }));
      buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: local ? newLocalGame : newLinkGame, text: 'Rematch' }));
    } else if (ui.pending) {
      status = shown.winner !== null ? 'That wins the game! Lock it in?' : 'Happy with that move?';
      buttons.push(h('button', { class: 'btn', type: 'button', text: 'Undo', onclick: function () { ui.pending = null; render(); } }));
      buttons.push(h('button', {
        class: 'btn primary', type: 'button', text: 'Lock in & send',
        onclick: function () { var mv = ui.pending; ui.pending = null; commit(mv); render(); sendLink(); }
      }));
    } else if (myTurn) {
      status = mustPass ? 'No move possible. Tap one of your cards to give it up.'
        : (local ? myName + "'s turn. " : 'Your turn. ') + 'Tap a piece, then where it goes.';
    } else if (!local) {
      status = base.n === 0 ? 'Coin flip says ' + rivalName + ' goes first. Send the challenge!' : 'Waiting for ' + rivalName + '…';
      buttons.push(h('button', { class: 'btn', type: 'button', onclick: copyLink, text: 'Copy link' }));
      buttons.push(h('button', { class: 'btn primary', type: 'button', onclick: sendLink, text: base.n === 0 ? 'Send challenge' : 'Send link again' }));
    } else {
      status = '';
    }

    var view = h('section', { class: 'play' },
      h('header', { class: 'bar' },
        h('button', { class: 'icon', type: 'button', 'aria-label': 'Back to home', onclick: goHome, text: '‹' }),
        h('div', { class: 'who' },
          h('span', { class: 'chip s' + viewer, text: myName }), ' vs ',
          h('span', { class: 'chip s' + rival, text: rivalName })),
        h('button', { class: 'icon', type: 'button', 'aria-label': 'How to play', onclick: function () { ui.modal = { type: 'help' }; render(); }, text: '?' })),
      handRow(rival, shown, viewer, false, []),
      h('div', { class: 'boardwrap' }, boardEl(shown, viewer, myTurn && !mustPass, targets)),
      handRow(viewer, shown, viewer, myTurn, askCards),
      h('footer', { class: 'actions' },
        h('p', { class: 'status', role: 'status', text: status }),
        buttons.length ? h('div', { class: 'btns' }, buttons) : null));

    if (ui.handoff) {
      var nextName = nameOf(r, base.turn, viewer);
      view.appendChild(h('div', { class: 'overlay' },
        h('div', { class: 'sheet' },
          h('h2', { text: 'Pass the phone to ' + nextName }),
          h('p', { text: 'No peeking at the screen on the way.' }),
          h('button', { class: 'btn primary', type: 'button', text: "I'm " + nextName + ', go', onclick: function () { ui.handoff = false; render(); } }))));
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
      var r = store.games[id], s = gameSummary(r);
      if (!s) return;
      list.push(h('li', null,
        h('button', { class: 'game', type: 'button', onclick: function () { openGame(id); } },
          h('span', { class: 'gname', text: r.mode === 'link' ? 'vs ' + s.rival : s.rival }),
          h('span', { class: 'gstate' + (s.hot ? ' hot' : ''), text: s.state })),
        h('button', { class: 'icon small', type: 'button', 'aria-label': 'Delete game', onclick: function () { deleteGame(id); }, text: '✕' })));
    });

    return h('section', { class: 'home' },
      h('div', { class: 'hero' },
        h('div', { class: 'logo', 'aria-hidden': 'true' }, h('span', { class: 'piece s0 boss', text: '👑' }), h('span', { class: 'bolt', text: '⚡' }), h('span', { class: 'piece s1 boss', text: '👑' })),
        h('h1', { text: 'Sibling Showdown' }),
        h('p', { class: 'tag', text: 'Settle it like siblings. One move at a time.' })),
      h('label', { class: 'field' }, h('span', { text: 'Your name' }),
        h('input', {
          id: 'name', type: 'text', maxlength: '14', autocomplete: 'given-name', placeholder: 'e.g. Dee', value: store.name,
          oninput: function (e) { store.name = G.cleanName(e.target.value); save(); }
        })),
      h('button', { class: 'btn primary big', type: 'button', onclick: newLinkGame, text: 'Challenge your sibling' }),
      h('button', { class: 'btn big', type: 'button', onclick: newLocalGame, text: 'Pass & play on this phone' }),
      list.length ? h('div', { class: 'games' },
        h('h2', { text: 'Your games' }),
        h('ul', null, list)) : null,
      h('p', { class: 'tally' }, 'Wins ', h('b', { text: String(store.tally.w) }), ' · Losses ', h('b', { text: String(store.tally.l) })),
      h('div', { class: 'links' },
        h('button', { class: 'link', type: 'button', onclick: function () { ui.modal = { type: 'help' }; render(); }, text: 'How to play' }),
        h('button', { class: 'link', type: 'button', onclick: function () { ui.modal = { type: 'paste' }; render(); }, text: 'Open a move link' })));
  }

  function closeModal() { ui.modal = null; render(); }

  function askName(then) { ui.modal = { type: 'name', then: then }; render(); }

  function modalView() {
    var m = ui.modal, body;
    if (m.type === 'help') {
      body = [
        h('h2', { text: 'How to play' }),
        h('ul', { class: 'rules' },
          h('li', { text: 'You each have a boss 👑 and four socks 🧦.' }),
          h('li', { text: 'On your turn, use one of your two cards. The coloured squares on a card show where a piece can jump to from the white square.' }),
          h('li', { text: 'Land on a rival piece to capture it. You cannot land on your own.' }),
          h('li', { text: 'The card you used goes to the middle, and you pick up the one marked NEXT. Your rival gets your used card after their move.' }),
          h('li', { text: "Win by capturing the rival boss, or by walking your boss into your rival's room (the square their boss started on)." }),
          h('li', { text: 'Playing by link: after each move, send the link. Your sibling taps it to see your move and play theirs.' })),
        h('button', { class: 'btn primary', type: 'button', onclick: closeModal, text: 'Got it' })
      ];
    } else if (m.type === 'name') {
      var input = h('input', { type: 'text', maxlength: '14', placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'given-name' });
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
      var box = h('input', { type: 'text', placeholder: 'Paste the link here', 'aria-label': 'Move link', inputmode: 'url' });
      var open = function () { if (importLink(box.value)) return; box.focus(); };
      body = [h('h2', { text: 'Open a move link' }),
        h('p', { text: 'If tapping the link opened a different browser, copy it and paste it here instead.' }), box,
        h('div', { class: 'btns' },
          h('button', { class: 'btn', type: 'button', onclick: closeModal, text: 'Cancel' }),
          h('button', { class: 'btn primary', type: 'button', onclick: open, text: 'Open' }))];
    } else if (m.type === 'link') {
      var out = h('input', { type: 'text', readonly: true, value: m.url, 'aria-label': 'Game link', onfocus: function (e) { e.target.select(); } });
      body = [h('h2', { text: 'Copy this link' }), out,
        h('button', { class: 'btn primary', type: 'button', onclick: closeModal, text: 'Done' })];
    }
    return h('div', { class: 'overlay', onclick: function (e) { if (e.target === e.currentTarget && m.type !== 'name') closeModal(); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, body));
  }

  function render() {
    var view;
    if (ui.screen === 'play' && rec()) view = playView();
    else { ui.screen = 'home'; view = homeView(); }
    app.replaceChildren(view);
    if (ui.modal) app.appendChild(modalView());
  }

  // ---------- start-up ----------
  function readHash() {
    if (!/[#&]g=/.test(location.hash)) return false;
    var hash = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    return importLink(hash);
  }

  window.addEventListener('hashchange', readHash);
  if (!readHash()) render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
  }
})();
