'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../game.js');

// Small seeded generator so failures are repeatable.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('deck: 16 unique cards, every card can go forwards, all within reach 2', () => {
  assert.strictEqual(G.CARDS.length, 16);
  const seen = new Set();
  for (const c of G.CARDS) {
    const key = c.moves.map((m) => m.join(',')).sort().join('|');
    assert.ok(!seen.has(key), 'duplicate pattern: ' + c.name);
    seen.add(key);
    assert.ok(c.moves.some((m) => m[1] > 0), c.name + ' has no forward move');
    for (const m of c.moves) {
      assert.ok(Math.abs(m[0]) <= 2 && Math.abs(m[1]) <= 2 && (m[0] || m[1]), c.name);
    }
    assert.strictEqual(new Set(c.moves.map((m) => m.join(','))).size, c.moves.length);
  }
});

test('deck is left/right fair: every card is symmetric or has its mirror in the deck', () => {
  const keys = G.CARDS.map((c) => c.moves.map((m) => m.join(',')).sort().join('|'));
  for (const c of G.CARDS) {
    const mirror = c.moves.map((m) => [-m[0], m[1]].join(',')).sort().join('|');
    assert.ok(keys.includes(mirror), c.name + ' has no mirror');
  }
});

test('start position and orientation', () => {
  const g = G.newGame(rng(1));
  const st = G.startState(g);
  assert.strictEqual(st.board.filter(Boolean).length, 10);
  assert.ok(st.board[2].boss && st.board[2].side === 0);
  assert.ok(st.board[22].boss && st.board[22].side === 1);
  // forwards for side 0 is +y, for side 1 is -y, and left/right flips too
  assert.strictEqual(G.target(0, 2, [1, 1]), 8);
  assert.strictEqual(G.target(1, 22, [1, 1]), 16);
  assert.strictEqual(G.target(0, 0, [-1, 0]), -1);
});

test('random playouts stay legal, end properly, and survive a link round trip', () => {
  let wins = 0, ko = 0, home = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    const g = G.newGame(r);
    assert.strictEqual(new Set(g.cards).size, 5);
    let st = G.startState(g);
    while (st.winner === null && g.moves.length < 400) {
      const legal = G.legalMoves(st);
      const m = legal.length
        ? legal[Math.floor(r() * legal.length)]
        : { card: st.hands[st.turn][0], from: -1, to: -1 };
      st = G.applyMove(st, m);
      g.moves.push(m);
      // five cards always in play, no duplicates
      const inPlay = [...st.hands[0], ...st.hands[1], st.spare];
      assert.strictEqual(new Set(inPlay).size, 5);
      assert.deepStrictEqual([...inPlay].sort(), [...g.cards].sort());
    }
    if (st.winner !== null) {
      wins++;
      if (st.winType === 'ko') {
        ko++;
        assert.ok(!st.board.some((p) => p && p.boss && p.side !== st.winner));
      } else {
        home++;
        const p = st.board[G.HOME[1 - st.winner]];
        assert.ok(p && p.boss && p.side === st.winner);
      }
      assert.deepStrictEqual(G.legalMoves(st), []);
      assert.throws(() => G.applyMove(st, g.moves[0]));
    }
    g.names = ['Sam', 'Alex 😈'];
    const back = G.decodeGame(G.encodeGame(g, 1));
    assert.strictEqual(back.to, 1);
    assert.deepStrictEqual(back.game, g);
    assert.deepStrictEqual(G.replay(back.game), st);
  }
  assert.ok(wins > 250, 'most random games should finish, got ' + wins);
  assert.ok(ko > 0 && home > 0, 'both win types should occur');
});

test('illegal moves and tampered links are rejected', () => {
  const g = G.newGame(rng(7));
  const st = G.startState(g);
  const legal = G.legalMoves(st);
  assert.ok(legal.length > 0);
  // a card the mover does not hold
  assert.throws(() => G.applyMove(st, { card: st.hands[1 - st.turn][0], from: legal[0].from, to: legal[0].to }));
  // teleporting
  const far = st.turn === 0 ? 22 : 2;
  assert.throws(() => G.applyMove(st, { card: st.hands[st.turn][0], from: legal[0].from, to: far }));
  // passing while a move exists
  assert.throws(() => G.applyMove(st, { card: st.hands[st.turn][0], from: -1, to: -1 }));
  // landing on your own piece
  const own = st.turn === 0 ? [0, 1] : [20, 21];
  assert.throws(() => G.applyMove(st, { card: st.hands[st.turn][0], from: own[0], to: own[1] }));

  assert.throws(() => G.decodeGame('not-a-game'));
  assert.throws(() => G.decodeGame(''));
  const bad = { ...g, moves: [{ card: st.hands[st.turn][0], from: legal[0].from, to: far }] };
  const decoded = G.decodeGame(G.encodeGame(bad, 0));
  assert.throws(() => G.replay(decoded.game));
});

test('a boss walking onto the rival home square wins', () => {
  // Build a state by hand: side 0 boss one step below the rival home, holding a forward card.
  const board = new Array(25).fill(null);
  board[17] = { side: 0, boss: true };
  board[20] = { side: 1, boss: true };
  const st = { board, hands: [[3, 4], [5, 6]], spare: 7, turn: 0, winner: null, winType: null, last: null, n: 0 };
  const after = G.applyMove(st, { card: 3, from: 17, to: 22 });
  assert.strictEqual(after.winner, 0);
  assert.strictEqual(after.winType, 'home');
  assert.deepStrictEqual(after.hands[0], [7, 4]);
  assert.strictEqual(after.spare, 3);
});

test('a player with no possible move must pass a card', () => {
  // Side 0 has one minion in the top-right corner; its cards only go off the board from there.
  const board = new Array(25).fill(null);
  board[24] = { side: 0, boss: true };
  board[0] = { side: 1, boss: true };
  // Shotgun! (0) from the far corner: forward 2 is off, right is off, left lands on own piece.
  board[23] = { side: 0, boss: false };
  const st = { board, hands: [[0, 0], [5, 6]], spare: 7, turn: 0, winner: null, winType: null, last: null, n: 0 };
  // minion on 23 can still step left with Shotgun!, so block that too
  board[22] = { side: 0, boss: false };
  board[21] = { side: 0, boss: false };
  board[20] = { side: 0, boss: false };
  assert.deepStrictEqual(G.legalMoves(st), []);
  const after = G.applyMove(st, { card: 0, from: -1, to: -1 });
  assert.strictEqual(after.turn, 1);
  assert.strictEqual(after.spare, 0);
  assert.deepStrictEqual(after.board, board);
});

test('names are cut to whole characters and stripped of anything that could break a message', () => {
  assert.strictEqual(G.cleanName('  Sam   the  great  '), 'Sam the great');
  assert.strictEqual(Array.from(G.cleanName('abcdefghijklm😈😈')).length, 14);
  assert.strictEqual(G.cleanName('abcdefghijklm😈😈'), 'abcdefghijklm😈');
  assert.strictEqual(G.cleanName('abc\ud83d'), 'abc');                 // half an emoji is dropped
  assert.strictEqual(G.cleanName('a\u202eb\u0000c\nd'), 'abc d');     // direction and control characters
  assert.strictEqual(G.cleanName(42), '');
  assert.doesNotThrow(() => encodeURIComponent(G.cleanName('abcdefghijklm\ud83d')));
});
