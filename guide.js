/*
 * Sibling Showdown - the "How to play" guide.
 * Three short steps, each acted out on a little looping board, then a "what happens when" page.
 * Guide.pages(chars) returns [{ step, title, scene, text, list }]. Scenes are plain DOM, no input.
 */
(function (root) {
  'use strict';

  var G = root.Game, Art = root.Art;

  function h(tag, cls, kids) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    (kids || []).forEach(function (k) {
      if (k == null) return;
      el.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
    });
    return el;
  }

  function cardByName(name) {
    for (var i = 0; i < G.CARDS.length; i++) if (G.CARDS[i].name === name) return G.CARDS[i];
    return G.CARDS[0];
  }

  // A full move card, drawn the same way as in the game.
  function fullCard(name) {
    var def = cardByName(name);
    var grid = h('div', 'grid5');
    for (var r = 0; r < 5; r++) {
      for (var c = 0; c < 5; c++) {
        var dx = c - 2, dy = 2 - r, cls = 'g';
        if (!dx && !dy) cls += ' me';
        else if (def.moves.some(function (m) { return m[0] === dx && m[1] === dy; })) cls += ' mv';
        grid.appendChild(h('i', cls));
      }
    }
    return h('div', 'card s0 gcard', [h('span', 'nm', [def.icon + ' ' + def.name]), grid]);
  }

  // A name-only card, for showing cards changing hands.
  function slimCard(name, cls) {
    var def = cardByName(name);
    return h('span', 'gslim ' + cls, [def.icon + ' ' + def.name]);
  }

  /*
   * A 3x3 corner of the board. items: [{ x, y, kind, side, boss, act, dx, dy }]
   *   kind 'piece' | 'dot' | 'star'     act 'hop' (jumps dx,dy squares) | 'pop' (gets knocked out)
   * x runs left to right, y runs top (far side) to bottom (your side).
   */
  function miniBoard(chars, size, items) {
    var board = h('div', 'gboard' + (size === 's' ? ' s' : ''));
    for (var y = 0; y < 3; y++) {
      for (var x = 0; x < 3; x++) {
        var cell = h('div', 'cell' + ((x + y) % 2 ? ' alt' : ''));
        items.forEach(function (it) {
          if (it.x !== x || it.y !== y) return;
          if (it.kind === 'star') { cell.className += ' home s' + it.side; return; }
          if (it.kind === 'dot') { cell.appendChild(h('span', 'gdot')); return; }
          var shadow = h('span', 'shadow' + (it.act ? ' g-' + it.act + '-sh' : ''));
          var piece = h('span', 'piece s' + it.side + (it.boss ? ' boss' : '') + (it.act ? ' g-' + it.act : ''),
            [Art.draw(chars, it.side, it.boss, 0)]);
          [shadow, piece].forEach(function (el) {
            el.style.setProperty('--dx', String(it.dx || 0));
            el.style.setProperty('--dy', String(it.dy || 0));
          });
          cell.appendChild(shadow);
          cell.appendChild(piece);
        });
        board.appendChild(cell);
      }
    }
    return h('div', 'gstage', [board]);
  }

  function caption(text) { return h('p', 'gcap', [text]); }

  function pages(chars) {
    // 1. Move: the card on the left, the same pattern as dots on the board, the piece taking one of them.
    var move = h('div', 'gscene row', [
      fullCard('Dead Arm'),
      h('span', 'garrow', ['➜']),
      miniBoard(chars, 'm', [
        { x: 1, y: 0, kind: 'dot' }, { x: 2, y: 0, kind: 'dot' }, { x: 0, y: 2, kind: 'dot' },
        { x: 1, y: 1, kind: 'piece', side: 0, act: 'hop', dx: 1, dy: -1 }
      ])
    ]);

    // 2. Capture, then the played card and the spare trade places.
    var capture = h('div', 'gscene col', [
      miniBoard(chars, 'm', [
        { x: 1, y: 1, kind: 'piece', side: 1, act: 'pop' },
        { x: 2, y: 0, kind: 'piece', side: 1 },
        { x: 0, y: 2, kind: 'piece', side: 0, act: 'hop', dx: 1, dy: -1 }
      ]),
      h('div', 'gswap', [
        h('div', 'gslot', [slimCard('Dead Arm', 's0 g-give'), h('small', '', ['Your hand'])]),
        h('div', 'gslot', [slimCard('Shotgun!', 'spare g-take'), h('small', '', ['Rival gets it next'])])
      ])
    ]);

    // 3. The two ways to win, side by side.
    var win = h('div', 'gscene row top', [
      h('div', 'gwin', [
        miniBoard(chars, 's', [
          { x: 1, y: 0, kind: 'piece', side: 1, boss: true, act: 'pop' },
          { x: 1, y: 1, kind: 'piece', side: 0, act: 'hop', dx: 0, dy: -1 },
          { x: 2, y: 2, kind: 'piece', side: 0 }
        ]),
        caption('Knock out their boss')
      ]),
      h('span', 'gor', ['or']),
      h('div', 'gwin', [
        miniBoard(chars, 's', [
          { x: 1, y: 0, kind: 'star', side: 1 },
          { x: 0, y: 1, kind: 'piece', side: 0, boss: true, act: 'hop', dx: 1, dy: -1 },
          { x: 2, y: 1, kind: 'piece', side: 1 }
        ]),
        caption('Walk your boss onto their ★')
      ])
    ]);

    return [
      {
        step: 1, title: 'Play a card to move', scene: move,
        text: 'Each card is a move pattern. From the dark square, a piece can jump to any coloured square. Tap a piece, then tap a yellow dot.'
      },
      {
        step: 2, title: 'Capture, then swap cards', scene: capture,
        text: 'Land on a rival piece and it is out. The card you played then goes to your rival, and you pick up the spare. Every move you make arms them.'
      },
      {
        step: 3, title: 'Two ways to win', scene: win,
        text: 'Take out the rival boss (the one wearing the crown), or get your own boss onto the star square where theirs started.'
      },
      {
        step: 0, title: 'What happens when…', scene: null, text: '',
        list: [
          ['You cannot move', 'Give up one of your cards and your turn passes.'],
          ['Both cards fit the move', 'Tap the card you would rather spend.'],
          ['You change your mind', 'Undo works until you lock the move in.'],
          ['You are on two phones', 'Lock in and send the link: your sibling taps it to see your move. Where live moves are on, one invite is enough and the rest arrive by themselves.']
        ]
      }
    ];
  }

  root.Guide = { pages: pages };
})(typeof self !== 'undefined' ? self : this);
