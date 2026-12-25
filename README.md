# FreeCell

The card game, with a solver at your side. It shows the best move, says whether you can still win, and can play deal after deal while you watch.

1. Go here: https://bracketdash.github.io/freecell/
2. Drag a card, or tap it and then where it goes. Tap it twice to send it to the best place it can go. Cards go home by themselves once nothing else could need them.
3. The blue button makes the best move, which is also marked on the cards. The line under them says how many moves a win would take from where you are, or that it can't find one, so you know when to Undo. Turn off **Show hints** to play without any of that.
4. Tap **Auto** to watch it play. The arrow at the top right makes it go faster. Turn on **Deal another after a win** and it keeps going, one deal after the next.
5. Deals have numbers, the same ones Windows made famous: type one into **Deal number** to play it. Playing somewhere else? **Enter your own** takes the cards as they were dealt, row by row.

Your game is saved in your browser.

## How it works

The solver looks at the most promising positions first: ones with more cards home, less on top of the next cards to go home, and more empty cells and columns. If one way of judging that gets nowhere, it starts again with another. Most deals take it a hundredth of a second, and out of 7,600 it tried, the only one it lost was 11982, which can't be won. It looks for a win, not the shortest one, though it does take out moves that turn out not to be needed. About 110 moves is usual.

Nearly every FreeCell deal can be won. The page says there's no way only when it has looked at every position. If it gives up before that, it says it can't find one.

Moving several cards at once follows the usual rule: as many as the empty cells and columns would let you move one by one.

## Built with

[Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the Auto button, the help window and the light / dark / system switch. Its utils plugin saves the game. Both load from jsDelivr, and the switch for how fast the cards move comes from [Hatchlings](https://github.com/bracketdash/hatchlings). The rest of the folder is the page, `app.js` (the page's code), `freecell.js` (the rules and the solver) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/freecell.test.js` checks the numbered deals against Windows' own, that several cards move together exactly when they could go one by one, and that the solver wins the first 700 deals with legal moves. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.
