/*
 * FreeCell: the rules, and a solver. No page access, so it works in Node too.
 *
 * A card is a number, rank * 4 + suit: ranks 0 (ace) to 12 (king), suits clubs, diamonds, hearts and spades.
 * A state is { cols: 8 strings, cells: 4 entries (a card, or -1), home: how many of each suit are home }.
 * A column is a string with one character for each card, bottom first, which makes copying and comparing cheap.
 */
(function (root) {
  "use strict";

  const SUITS = ["♣", "♦", "♥", "♠"].map((s) => s + "\uFE0E"), // (as text: some phones would draw an emoji)
     SUIT_NAMES = ["clubs", "diamonds", "hearts", "spades"];
  const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const RANK_NAMES = ["ace", "2", "3", "4", "5", "6", "7", "8", "9", "10", "jack", "queen", "king"];
  const BASE = 48; // card c is character BASE + c
  const ch = (card) => String.fromCharCode(BASE + card);
  const cardAt = (col, i) => col.charCodeAt(i) - BASE;
  const rank = (card) => card >> 2, suit = (card) => card & 3;
  const red = (card) => suit(card) === 1 || suit(card) === 2;
  const face = (card) => RANKS[rank(card)] + SUITS[suit(card)];
  const nameOf = (card) => `${RANK_NAMES[rank(card)]} of ${SUIT_NAMES[suit(card)]}`;
  /** May `a` go on `b` in a column? */
  const fits = (a, b) => rank(a) + 1 === rank(b) && red(a) !== red(b);

  /** The numbered deals that Windows made famous, 1 to 1,000,000 and on: the same number gives the same cards. */
  function deal(number) {
    let seed = number;
    const next = () => (seed = (Math.imul(seed, 214013) + 2531011) & 0x7fffffff) >> 16;
    const deck = Array.from({ length: 52 }, (_, i) => i), cols = Array(8).fill("");
    for (let i = 0; i < 52; i++) {
      const j = next() % deck.length;
      cols[i % 8] += ch(deck[j]);
      deck[j] = deck[deck.length - 1];
      deck.pop();
    }
    return { cols, cells: [-1, -1, -1, -1], home: [0, 0, 0, 0] };
  }

  /** The cards a column gives, bottom first. */
  const cardsOf = (col) => [...col].map((c) => c.charCodeAt(0) - BASE);
  const colOf = (cards) => cards.map(ch).join("");

  /** How many cards at the end of a column run down in alternating colors. */
  function runLength(col) {
    let n = col.length ? 1 : 0;
    while (n < col.length && fits(cardAt(col, col.length - n), cardAt(col, col.length - n - 1))) n++;
    return n;
  }

  /** How many cards can move at once: one by one through the free cells and the empty columns. */
  function capacity(state, toEmpty) {
    const free = state.cells.filter((c) => c < 0).length;
    let empty = state.cols.filter((c) => !c).length;
    if (toEmpty) empty--;
    return (free + 1) << Math.max(0, empty);
  }

  /*
   * A move is { from, to, n }: places are 0 to 7 for columns, 8 to 11 for cells and 12 for home.
   */
  const CELL = 8, HOME = 12;

  function top(state, from) {
    if (from >= CELL) return state.cells[from - CELL];
    const col = state.cols[from];
    return col ? cardAt(col, col.length - 1) : -1;
  }

  function legal(state, { from, to, n = 1 }) {
    if (from === to || from >= HOME || n < 1) return false;
    if (from >= CELL ? n !== 1 || state.cells[from - CELL] < 0 : state.cols[from].length < n || runLength(state.cols[from]) < n) return false;
    if (to === HOME) return n === 1 && state.home[suit(top(state, from))] === rank(top(state, from));
    if (to >= CELL) return n === 1 && state.cells[to - CELL] < 0;
    const first = from >= CELL ? top(state, from) : cardAt(state.cols[from], state.cols[from].length - n), col = state.cols[to];
    if (col && !fits(first, cardAt(col, col.length - 1))) return false;
    return n <= capacity(state, !col);
  }

  function apply(state, { from, to, n = 1 }) {
    const cols = state.cols.slice(), cells = state.cells.slice(), home = state.home.slice();
    let moved;
    if (from >= CELL) { moved = ch(cells[from - CELL]); cells[from - CELL] = -1; }
    else { moved = cols[from].slice(-n); cols[from] = cols[from].slice(0, -n); }
    if (to === HOME) home[suit(moved.charCodeAt(0) - BASE)]++;
    else if (to >= CELL) cells[to - CELL] = moved.charCodeAt(0) - BASE;
    else cols[to] += moved;
    return { cols, cells, home };
  }

  const won = (state) => state.home.every((n) => n === 13);

  /** Could another card still want this one to land on? If not, it may as well go home. */
  function safeHome(state, card) {
    const r = rank(card), h = state.home;
    if (h[suit(card)] !== r) return false;
    if (r <= 1) return true;
    return red(card) ? h[0] >= r && h[3] >= r : h[1] >= r && h[2] >= r;
  }

  /** The next card that can go home at no cost, as a move, or null. */
  function homeMove(state) {
    for (let from = 0; from < HOME; from++) {
      const card = top(state, from);
      if (card >= 0 && safeHome(state, card)) return { from, to: HOME, n: 1 };
    }
    return null;
  }

  /** Every move worth making, for the solver: `all` adds part of a run going to an empty column. */
  function moves(state, all = false) {
    const out = [], { cols, cells } = state;
    const cell = cells.indexOf(-1), empty = cols.indexOf("");
    const most = capacity(state, false), mostEmpty = empty < 0 ? 0 : capacity(state, true);
    for (let from = 0; from < HOME; from++) {
      const card = top(state, from);
      if (card < 0) continue;
      if (state.home[suit(card)] === rank(card)) out.push({ from, to: HOME, n: 1 });
      const col = from < CELL ? cols[from] : "", run = from < CELL ? runLength(col) : 1;
      for (let to = 0; to < 8; to++) {
        if (to === from || !cols[to]) continue;
        const under = cardAt(cols[to], cols[to].length - 1), n = rank(under) - rank(card);
        if (n < 1 || n > run || n > most) continue;
        const first = from < CELL ? cardAt(col, col.length - n) : card;
        if (fits(first, under)) out.push({ from, to, n });
      }
      if (empty >= 0) {
        const n = Math.min(run, mostEmpty);
        if (from >= CELL) out.push({ from, to: empty, n: 1 });
        else for (let k = n; k >= 1; k--) {
          if (k < col.length && (all || k === n)) out.push({ from, to: empty, n: k });
        }
      }
      if (from < CELL && cell >= 0) out.push({ from, to: CELL + cell, n: 1 });
    }
    return out;
  }

  /* ---------- solving ---------- */

  const sortCells = (cells) => cells.slice().sort((a, b) => a - b);
  /** The same for any two states that only differ in which column or cell is which. */
  const keyOf = (state) => state.cols.slice().sort().join("/") + "|" + colOf(sortCells(state.cells)) + "|" + state.home.join();

  /** How far from won it looks: cards not home yet, what's buried over the next ones to go, and bad order. */
  function estimate(state) {
    let score = 0, left = 52;
    for (let s = 0; s < 4; s++) left -= state.home[s];
    const cells = state.cells.filter((c) => c >= 0).length, empty = state.cols.filter((c) => !c).length;
    for (const col of state.cols) {
      let low = 99;
      for (let i = 0; i < col.length; i++) {
        const c = cardAt(col, i), r = rank(c);
        // Cards over one that's needed soon
        const wait = r - state.home[suit(c)];
        if (wait < 2) score += (col.length - 1 - i) * (wait === 0 ? 3 : 1);
        if (low < r) score += 1; // on top of a lower card, so it has to move first
        else low = r;
        if (i && !fits(c, cardAt(col, i - 1))) score += 1;
      }
    }
    return left * 4 + score * 2 + cells * 2 - empty * 3 + (cells === 4 && !empty ? 6 : 0);
  }

  /**
   * A search for a way to win from `start`. Call step(ms) until `done`; then `path` is the moves, or null.
   * `proven` says that every state was looked at, so there really is no way.
   */
  function solver(start, { most = 80000, weights = [1, 3, 0.3] } = {}) {
    // A heap for the most promising first, by estimate and then by moves made.
    const heap = [], seen = new Map();
    let all = false, count = 0, go = 0; // each go sees "how promising" its own way, and what stumps one rarely stumps the next
    const push = (node) => {
      let i = heap.push(node) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p].f <= node.f) break;
        heap[i] = heap[p];
        i = p;
      }
      heap[i] = node;
    };
    const pop = () => {
      const best = heap[0], last = heap.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let k = 2 * i + 1;
          if (k >= heap.length) break;
          if (k + 1 < heap.length && heap[k + 1].f < heap[k].f) k++;
          if (heap[k].f >= last.f) break;
          heap[i] = heap[k];
          i = k;
        }
        heap[i] = last;
      }
      return best;
    };
    const add = (state, parent, made, g) => {
      const key = keyOf(state);
      if (seen.has(key)) return;
      seen.set(key, true);
      push({ state, parent, made, g, f: estimate(state) + g * weights[go] });
    };
    const begin = () => {
      heap.length = 0;
      seen.clear();
      add(start, null, null, 0);
    };
    const self = {
      done: false, path: null, proven: false,
      get looked() { return count; },
      step(ms = 10) {
        const until = performance.now() + ms;
        let n = 0;
        while (!self.done && ((++n & 15) || performance.now() < until)) {
          if (!heap.length) {
            if (all) { self.done = self.proven = true; break; }
            all = true; // now with every move there is, before saying there's no way
            begin();
          }
          const node = pop();
          if (won(node.state)) {
            const path = [];
            for (let k = node; k.parent; k = k.parent) path.push(k.made);
            self.path = shorten(start, path.reverse());
            self.done = true;
            break;
          }
          count++;
          if (seen.size > most * 4 || count > most * (go + 1)) {
            if (++go >= weights.length) { self.done = true; break; }
            begin();
            continue;
          }
          const free = homeMove(node.state);
          for (const move of free ? [free] : moves(node.state, all)) add(apply(node.state, move), node, move, node.g + 1);
        }
        return self.done;
      },
    };
    begin();
    return self;
  }

  function solve(state, options) {
    const s = solver(state, options);
    while (!s.done) s.step(1000);
    return s;
  }

  /** Take out moves that turn out not to be needed. */
  function shorten(start, path) {
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < path.length; i++) {
        const without = replay(start, path.slice(0, i).concat(path.slice(i + 1)));
        if (without) { path = without; changed = true; i--; continue; }
        // A card that goes A to B, and next time it moves B to C, may as well go straight to C.
        const { from, to, n } = path[i];
        for (let j = i + 1; j < path.length; j++) {
          const m = path[j];
          if (m.from === to && m.n === n) {
            const straight = replay(start, [...path.slice(0, i), { from, to: m.to, n }, ...path.slice(i + 1, j), ...path.slice(j + 1)]);
            if (straight) { path = straight; changed = true; }
            break;
          }
          if (m.from === to || m.to === to || m.from === from || m.to === from) break;
        }
      }
    }
    return path;
  }

  /** The path, if it's all legal and it wins. */
  function replay(start, path) {
    let state = start;
    for (const move of path) {
      if (!legal(state, move)) return null;
      state = apply(state, move);
    }
    return won(state) ? path : null;
  }

  /** Is this all 52 cards, each once, in a shape the game allows? */
  function isState(s) {
    if (!s || !Array.isArray(s.cols) || s.cols.length !== 8 || !s.cols.every((c) => typeof c === "string") || !Array.isArray(s.cells) || s.cells.length !== 4 ||
      !Array.isArray(s.home) || s.home.length !== 4 || !s.home.every((n) => Number.isInteger(n) && n >= 0 && n <= 13)) return false;
    const cards = [...s.cols.flatMap(cardsOf), ...s.cells.filter((c) => c !== -1)];
    s.home.forEach((n, k) => { for (let r = 0; r < n; r++) cards.push(r * 4 + k); });
    return cards.length === 52 && new Set(cards).size === 52 && cards.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
  }

  const FreeCell = { SUITS, RANKS, CELL, HOME, deal, cardsOf, colOf, rank, suit, red, face, nameOf, fits, runLength, capacity, top, legal, apply, won, homeMove, moves, solver, solve, replay, isState, keyOf };
  if (typeof module !== "undefined" && module.exports) module.exports = FreeCell;
  else root.FreeCell = FreeCell;
})(typeof window !== "undefined" ? window : globalThis);
