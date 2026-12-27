/*
 * Sibling Showdown - piece art.
 * Every character is drawn here as SVG shapes, so the game ships no image files for pieces.
 * Art.draw(setId, side, boss, look) returns an <svg> element.
 *   side: 0 (red) or 1 (blue)   boss: true for the crowned leader
 *   look: -1 glance left, 0 straight, 1 glance right
 */
(function (root) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var INK = '#3b2a1a';
  var GOLD = '#ffd23f';
  var CREAM = '#fff8e6';
  var TEAM = [
    { m: '#e8503a', d: '#b93522', l: '#ffc2b6' },
    { m: '#3a7be8', d: '#2457b8', l: '#c3d8ff' }
  ];

  function el(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  // Small drawing kit: each call appends one shape to the current picture.
  function kit(svg) {
    var k = {
      path: function (d, fill, sw, extra) {
        var a = { d: d, fill: fill || 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
        if (sw !== 0) { a.stroke = INK; a['stroke-width'] = sw || 3; }
        Object.keys(extra || {}).forEach(function (x) { a[x] = extra[x]; });
        svg.appendChild(el('path', a));
        return k;
      },
      oval: function (cx, cy, rx, ry, fill, sw, extra) {
        var a = { cx: cx, cy: cy, rx: rx, ry: ry, fill: fill || 'none' };
        if (sw !== 0) { a.stroke = INK; a['stroke-width'] = sw || 3; }
        Object.keys(extra || {}).forEach(function (x) { a[x] = extra[x]; });
        svg.appendChild(el('ellipse', a));
        return k;
      },
      eye: function (cx, cy, r, look) {
        k.oval(cx, cy, r, r, '#fff', 2.4);
        k.oval(cx + (look || 0) * r * 0.3, cy + r * 0.12, r * 0.45, r * 0.45, INK, 0);
        k.oval(cx + (look || 0) * r * 0.3 - r * 0.16, cy - r * 0.08, r * 0.15, r * 0.15, '#fff', 0);
        return k;
      },
      // angry eyebrows for the boss
      brows: function (x1, x2, y, len) {
        return k.path('M' + (x1 - len) + ' ' + (y - 3) + 'l' + (2 * len) + ' 5M' + (x2 + len) + ' ' + (y - 3) + 'l' + (-2 * len) + ' 5', 'none', 3.4);
      },
      // paper crown, centred on cx, sitting on baseline y
      crown: function (cx, y, team) {
        k.path('M' + (cx - 16) + ' ' + y + 'l-3-17 11 8 8-13 8 13 11-8-3 17z', GOLD, 3);
        k.oval(cx, y - 6.5, 2.8, 2.8, team.m, 1.6);
        return k;
      }
    };
    return k;
  }

  function frame(boss) {
    return el('svg', { viewBox: boss ? '0 -20 64 100' : '0 0 64 80', 'aria-hidden': 'true', focusable: 'false' });
  }

  // ---------- 1. Cats vs dogs ----------
  function pets(side, boss, look) {
    var t = TEAM[side], svg = frame(boss), k = kit(svg);
    // tail
    k.path(side === 0 ? 'M45 68q14-1 10-17' : 'M45 66q10-4 9-13', 'none', 9)
      .path(side === 0 ? 'M45 68q14-1 10-17' : 'M45 66q10-4 9-13', 'none', 0, { stroke: t.m, 'stroke-width': 4.5 });
    // feet and body
    k.oval(24, 76, 6.5, 3.6, t.d, 2.6).oval(40, 76, 6.5, 3.6, t.d, 2.6);
    k.oval(32, 63, 15, 13.5, t.m, 3).oval(32, 67, 8.5, 8, t.l, 0);
    if (side === 0) {
      // cat: pointed ears behind the head
      k.path('M15 23L11 3l16 9z', t.m, 3).path('M49 23L53 3l-16 9z', t.m, 3);
      k.path('M17 17l-2-8 7 4z', t.l, 0).path('M47 17l2-8-7 4z', t.l, 0);
      k.oval(32, 31, 20.5, 19, t.m, 3);
      k.path('M7 33h10M8 39l9-2M57 33H47M56 39l-9-2', 'none', 1.9);
      k.eye(23.5, 28, 5.8, look).eye(40.5, 28, 5.8, look);
      k.path('M29.5 36h5l-2.5 3z', INK, 1.5);
      k.path(boss ? 'M26 43q6-3 12 0' : 'M32 39q-3 5-7 2M32 39q3 5 7 2', 'none', 2.4);
    } else {
      // dog: round head, floppy ears over the sides
      k.oval(32, 31, 20, 19, t.m, 3);
      k.path('M14 20q-10 8-4 25 8 0 9-13z', t.d, 3).path('M50 20q10 8 4 25-8 0-9-13z', t.d, 3);
      k.oval(32, 40, 10.5, 8, t.l, 2.2);
      k.eye(23.5, 27, 5.6, look).eye(40.5, 27, 5.6, look);
      k.oval(32, 36, 4, 2.9, INK, 0);
      k.path(boss ? 'M27 45q5-3 10 0' : 'M32 39v3M32 42q-3 4-7 1M32 42q3 4 7 1', 'none', 2.3);
    }
    if (boss) k.brows(23.5, 40.5, side === 0 ? 20 : 19.5, 6).crown(32, 14, t);
    return svg;
  }

  // ---------- 2. Little monsters ----------
  function monsters(side, boss, look) {
    var t = TEAM[side], svg = frame(boss), k = kit(svg);
    k.oval(23, 76, 7, 3.6, t.d, 2.6).oval(41, 76, 7, 3.6, t.d, 2.6);
    if (side === 0) {
      // horned, two eyes, toothy grin
      k.path('M18 22L9 5l15 8z', CREAM, 2.8).path('M46 22L55 5l-15 8z', CREAM, 2.8);
      k.path('M11 44C11 22 20 10 32 10s21 12 21 34v19c0 8-5 12-12 12H23c-7 0-12-4-12-12z', t.m, 3);
      k.oval(19, 60, 2.6, 2.6, t.d, 0).oval(45, 63, 3.2, 3.2, t.d, 0).oval(41, 56, 1.8, 1.8, t.d, 0);
      k.eye(24, 30, 6.6, look).eye(40, 30, 6.6, look);
      k.path('M20 45q12 12 24 0z', INK, 2.4);
      k.path('M25 46.5l3 5 3-5zM33 46.5l3 5 3-5z', '#fff', 0);
      if (boss) k.brows(24, 40, 21, 6.5);
    } else {
      // gumdrop body, eyes on stalks, underbite fangs
      k.path('M9 67C9 38 18 22 32 22s23 16 23 45c0 6-4 9-10 9H19c-6 0-10-3-10-9z', t.m, 3);
      k.oval(19, 62, 2.8, 2.8, t.d, 0).oval(46, 58, 3.2, 3.2, t.d, 0).oval(42, 67, 1.9, 1.9, t.d, 0);
      if (boss) k.crown(32, 23, t);
      k.path('M21 30L11 15M43 30L53 15', 'none', 8)
        .path('M21 30L11 15M43 30L53 15', 'none', 0, { stroke: t.m, 'stroke-width': 3.6, 'stroke-linecap': 'round' });
      k.eye(10, 13, 6.6, look).eye(54, 13, 6.6, look);
      k.path(boss ? 'M20 50q12 5 24 0' : 'M20 47q12 9 24 0', 'none', 3);
      k.path(boss ? 'M24 51l3-7 3 7zM34 51l3-7 3 7z' : 'M25 51l2.5-5.5 2.5 5.5zM34 51l2.5-5.5 2.5 5.5z', '#fff', 2);
    }
    if (boss && side === 0) k.crown(32, 12, t);
    return svg;
  }

  // ---------- 3. Box-head kids ----------
  function boxkids(side, boss, look) {
    var t = TEAM[side], svg = frame(boss), k = kit(svg), box = '#dcae6e';
    if (boss) k.path('M20 49L7 75h50L44 49z', t.d, 3); // blanket cape
    k.oval(24, 76, 6.5, 3.6, INK, 0).oval(40, 76, 6.5, 3.6, INK, 0);
    k.path('M19 55l-8 7M45 55l8 7', 'none', 4);
    k.path('M19 51q0-5 5-5h16q5 0 5 5v16q0 6-6 6H25q-6 0-6-6z', t.m, 3);
    // cardboard box helmet with a painted team band and a strip of tape
    k.path('M9 9h46v38H9z', box, 3);
    k.path('M10.5 10.5h43v8h-43z', t.m, 0);
    k.path('M9 19h46', 'none', 2, { opacity: 0.55 });
    k.path('M28 9h8v10h-8z', CREAM, 1.8);
    k.eye(22, 31, 6.6, look).eye(42, 31, 6.6, look);
    k.path(boss ? 'M25 42q7-3 14 0' : 'M25 40q7 5 14 0', 'none', 3);
    if (boss) k.brows(22, 42, 23, 6.5).crown(32, 9, t);
    return svg;
  }

  // ---------- 4. Sock puppets ----------
  function socks(side, boss, look) {
    var t = TEAM[side], svg = frame(boss), k = kit(svg);
    k.path('M13 34C13 16 21 7 32 7s19 9 19 27v32c0 7-5 11-12 11H25c-7 0-12-4-12-11z', t.m, 3);
    k.path('M39 9c7 4 11 12 11 25v32c0 6-4 9-10 10 3-3 4-6 4-11V31c0-10-2-17-5-22z', t.d, 0, { opacity: 0.55 });
    k.path('M14.6 55h34.8v6H14.6z', CREAM, 0).path('M14.6 64h34.8v3.5H14.6z', t.l, 0);
    k.eye(24, 27, 7.4, look).eye(40, 27, 7.4, look);
    k.path(boss ? 'M22 43q9 6 21-2' : 'M21 42q11 8 22 0', 'none', 3);
    if (boss) k.brows(24, 40, 17, 6.5).crown(32, 10, t);
    return svg;
  }

  var SETS = [
    { id: 'pets', name: 'Cats vs dogs', draw: pets },
    { id: 'monsters', name: 'Little monsters', draw: monsters },
    { id: 'boxkids', name: 'Box-head kids', draw: boxkids },
    { id: 'socks', name: 'Sock puppets', draw: socks }
  ];

  function draw(setId, side, boss, look) {
    var set = SETS.filter(function (x) { return x.id === setId; })[0] || SETS[0];
    return set.draw(side, !!boss, look || 0);
  }

  root.Art = { SETS: SETS, draw: draw, TEAM: TEAM };
})(typeof self !== 'undefined' ? self : this);
