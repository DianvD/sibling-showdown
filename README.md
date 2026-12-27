# Sibling Showdown

A two-player, turn-based board game for siblings, played on two phones whenever you each have a minute.

- 5x5 board. Each side has a boss and four sidekicks.
- Five move cards are in play. You hold two; the one you use passes to your rival.
- Win by capturing the rival boss, or by walking your boss into your rival's room.

## How play works across two phones

There is no server and there are no accounts. The whole game (the starting cards plus every move) is packed into a link. After each move the app hands you a link to send, usually over WhatsApp. Your sibling taps it, sees your move and plays theirs.

Every link is replayed from the first move when it is opened, so a link with an illegal move is rejected and an old link never rolls a game back. A link is only trusted to add one move, made by your rival: anything bigger asks before it is accepted. Links are not signed, so this stops casual cheating rather than a determined one.

## Install on a phone

Open the site in Chrome on Android, then choose **Add to Home screen** (or **Install app**) from the menu.

## Development

It is plain HTML, CSS and JavaScript with no build step.

```
python -m http.server 8377
node --test test/game.test.js
```

- `game.js` holds the rules and the link format, with no DOM code.
- `art.js` draws the characters as SVG, so there are no image files for pieces.
- `guide.js` builds the animated how-to-play guide.
- `app.js` holds the screens and input.
- `sw.js` keeps the app working offline.
