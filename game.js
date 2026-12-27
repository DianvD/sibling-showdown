/*
 * Sibling Showdown - rules engine.
 * Pure logic, no DOM. Works in the browser (window.Game) and in Node (require).
 *
 * Board: 5x5, index = y * 5 + x. Side 0 starts on row y=0 and moves towards +y.
 * Side 1 starts on row y=4 and moves towards -y.
 * Card moves are [dx, dy] from the mover's point of view (dy > 0 is forwards).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Game = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CARDS = [
    { name: 'Shotgun!', icon: '🚗', moves: [[0, 2], [-1, 0], [1, 0]] },
    { name: 'Tattle-Tale', icon: '🗣️', moves: [[-1, 1], [1, 1], [0, -2]] },
    { name: 'Door Slam', icon: '🚪', moves: [[-2, 1], [2, 1], [0, -1]] },
    { name: 'Couch Hog', icon: '🛋️', moves: [[0, 1], [-2, 0], [2, 0], [0, -1]] },
    { name: 'Dead Arm', icon: '💪', moves: [[0, 1], [1, 1], [-1, -1]] },
    { name: 'Wet Willy', icon: '👂', moves: [[0, 1], [-1, 1], [1, -1]] },
    { name: 'Noogie', icon: '✊', moves: [[1, 2], [-1, 0], [0, -1]] },
    { name: 'Wedgie', icon: '🩲', moves: [[-1, 2], [1, 0], [0, -1]] },
    { name: 'Side Eye', icon: '👀', moves: [[2, 1], [-1, 0], [-1, -1]] },
    { name: 'Eye Roll', icon: '🙄', moves: [[-2, 1], [1, 0], [1, -1]] },
    { name: 'Copycat', icon: '🦜', moves: [[-1, 1], [1, 1], [1, -1]] },
    { name: 'Not Touching You', icon: '👉', moves: [[-1, 1], [1, 1], [-1, -1]] },
    { name: 'Remote Grab', icon: '📺', moves: [[0, 1], [2, 0], [-1, -1]] },
    { name: 'Snack Thief', icon: '🍪', moves: [[0, 1], [-2, 0], [1, -1]] },
    { name: "Wasn't Me", icon: '🤷', moves: [[1, 1], [0, -1], [-2, 0]] },
    { name: 'They Started It', icon: '😤', moves: [[-1, 1], [0, -1], [2, 0]] }
  ];

  var HOME = [2, 22]; // each side's home square (where its boss starts)
  var B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  var MAX_MOVES = 600;

  function initialBoard() {
    var b = [];
    for (var i = 0; i < 25; i++) b.push(null);
    for (var x = 0; x < 5; x++) {
      b[x] = { side: 0, boss: x === 2 };
      b[20 + x] = { side: 1, boss: x === 2 };
    }
    return b;
  }

  function newGame(rand) {
    rand = rand || Math.random;
    var deck = CARDS.map(function (_, i) { return i; });
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    var id = '';
    for (var k = 0; k < 6; k++) id += B36[Math.floor(rand() * 36)];
    return { id: id, first: rand() < 0.5 ? 0 : 1, cards: deck.slice(0, 5), moves: [], names: ['', ''] };
  }

  function startState(game) {
    var c = game.cards;
    return {
      board: initialBoard(),
      hands: [[c[0], c[1]], [c[2], c[3]]],
      spare: c[4],
      turn: game.first,
      winner: null,
      winType: null,
      last: null,
      n: 0
    };
  }

  // Where a piece of `side` standing on `from` lands with offset `mv`, or -1 if off the board.
  function target(side, from, mv) {
    var s = side === 0 ? 1 : -1;
    var x = (from % 5) + s * mv[0];
    var y = Math.floor(from / 5) + s * mv[1];
    if (x < 0 || x > 4 || y < 0 || y > 4) return -1;
    return y * 5 + x;
  }

  function legalMoves(st) {
    var out = [];
    if (st.winner !== null) return out;
    var hand = st.hands[st.turn];
    for (var i = 0; i < 25; i++) {
      var p = st.board[i];
      if (!p || p.side !== st.turn) continue;
      for (var h = 0; h < hand.length; h++) {
        var moves = CARDS[hand[h]].moves;
        for (var m = 0; m < moves.length; m++) {
          var t = target(st.turn, i, moves[m]);
          if (t < 0) continue;
          if (st.board[t] && st.board[t].side === st.turn) continue;
          out.push({ card: hand[h], from: i, to: t });
        }
      }
    }
    return out;
  }

  // A move is {card, from, to}. A pass (only allowed when no move is possible) is {card, from:-1, to:-1}.
  function applyMove(st, m) {
    if (st.winner !== null) throw new Error('game is over');
    var hand = st.hands[st.turn];
    var slot = hand.indexOf(m.card);
    if (slot < 0) throw new Error('card not in hand');
    var legal = legalMoves(st);
    var board = st.board.slice();
    var captured = null;
    var isPass = m.from === -1;
    if (isPass) {
      if (legal.length) throw new Error('cannot pass while a move is possible');
    } else {
      var ok = legal.some(function (l) { return l.card === m.card && l.from === m.from && l.to === m.to; });
      if (!ok) throw new Error('illegal move');
      captured = board[m.to];
      board[m.to] = board[m.from];
      board[m.from] = null;
    }
    var hands = [st.hands[0].slice(), st.hands[1].slice()];
    hands[st.turn][slot] = st.spare;
    var winner = null, winType = null;
    if (captured && captured.boss) { winner = st.turn; winType = 'ko'; }
    else if (!isPass && board[m.to].boss && m.to === HOME[1 - st.turn]) { winner = st.turn; winType = 'home'; }
    return {
      board: board,
      hands: hands,
      spare: m.card,
      turn: 1 - st.turn,
      winner: winner,
      winType: winType,
      last: { card: m.card, took: st.spare, from: m.from, to: m.to, side: st.turn, captured: captured },
      n: st.n + 1
    };
  }

  // Replays a whole game from the start. Throws if any move is illegal.
  function replay(game) {
    var st = startState(game);
    for (var i = 0; i < game.moves.length; i++) st = applyMove(st, game.moves[i]);
    return st;
  }

  function encodeMoves(moves) {
    var s = '';
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      s += B36[m.card] + (m.from === -1 ? 'zz' : B36[m.from] + B36[m.to]);
    }
    return s;
  }

  function decodeMoves(s) {
    if (typeof s !== 'string' || s.length % 3 !== 0 || s.length > MAX_MOVES * 3) throw new Error('bad moves');
    var out = [];
    for (var i = 0; i < s.length; i += 3) {
      var card = B36.indexOf(s[i]);
      if (card < 0 || card >= CARDS.length) throw new Error('bad card');
      if (s[i + 1] === 'z' && s[i + 2] === 'z') { out.push({ card: card, from: -1, to: -1 }); continue; }
      var from = B36.indexOf(s[i + 1]), to = B36.indexOf(s[i + 2]);
      if (from < 0 || from > 24 || to < 0 || to > 24) throw new Error('bad square');
      out.push({ card: card, from: from, to: to });
    }
    return out;
  }

  function toB64(str) {
    var bin = unescape(encodeURIComponent(str));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64(b64) {
    var s = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return decodeURIComponent(escape(atob(s)));
  }

  // Names travel in links, so keep them short and plain: whole characters only (never half an
  // emoji), no control or text-direction characters.
  function cleanName(n) {
    if (typeof n !== 'string') return '';
    var chars = Array.from(n.replace(/\s+/g, ' ')).filter(function (ch) {
      var c = ch.codePointAt(0);
      if (c >= 0xd800 && c <= 0xdfff) return false;                 // broken half of an emoji
      if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return false;       // control characters
      if ((c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return false;
      return true;
    });
    return Array.from(chars.join('').trim()).slice(0, 14).join('').trim();
  }

  // `to` is the side the link is meant for (the person receiving it).
  function encodeGame(game, to) {
    var cards = game.cards.map(function (c) { return B36[c]; }).join('');
    return toB64(JSON.stringify([1, game.id, game.first, cards, encodeMoves(game.moves),
      cleanName(game.names[0]), cleanName(game.names[1]), to]));
  }

  // Returns {game, to}. Throws on anything malformed. Does not check move legality (use replay).
  function decodeGame(str) {
    if (typeof str !== 'string' || str.length > 8000) throw new Error('bad link');
    var a = JSON.parse(fromB64(str));
    if (!Array.isArray(a) || a[0] !== 1) throw new Error('bad version');
    var id = a[1], first = a[2], cardStr = a[3], to = a[7];
    if (typeof id !== 'string' || !/^[a-z0-9]{4,12}$/.test(id)) throw new Error('bad id');
    if (first !== 0 && first !== 1) throw new Error('bad first');
    if (to !== 0 && to !== 1) throw new Error('bad recipient');
    if (typeof cardStr !== 'string' || cardStr.length !== 5) throw new Error('bad cards');
    var cards = [];
    for (var i = 0; i < 5; i++) {
      var c = B36.indexOf(cardStr[i]);
      if (c < 0 || c >= CARDS.length || cards.indexOf(c) >= 0) throw new Error('bad cards');
      cards.push(c);
    }
    return {
      game: { id: id, first: first, cards: cards, moves: decodeMoves(a[4]), names: [cleanName(a[5]), cleanName(a[6])] },
      to: to
    };
  }

  return {
    CARDS: CARDS,
    HOME: HOME,
    MAX_MOVES: MAX_MOVES,
    newGame: newGame,
    startState: startState,
    target: target,
    legalMoves: legalMoves,
    applyMove: applyMove,
    replay: replay,
    encodeMoves: encodeMoves,
    decodeMoves: decodeMoves,
    encodeGame: encodeGame,
    decodeGame: decodeGame,
    cleanName: cleanName
  };
});
