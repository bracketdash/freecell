// FreeCell: the deals, the rules and the solver. Run from the app's folder: npm test
const F = require("../freecell.js");
const { check, eq, section, done } = require("./check.js").suite();
const { CELL, HOME } = F;

let seed = 7;
const rand = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const text = (col) => F.cardsOf(col).map((c) => F.RANKS[F.rank(c)] + "CDHS"[F.suit(c)]).join(" ");

section("Deals", () => {
  eq("deal 1 is the one from Windows", F.deal(1).cols.map(text), [
    "JD KD 2S 4C 3S 6D 6S", "2D KC KS 5C 10D 8S 9C", "9H 9S 9D 10S 4S 8D 2H", "JC 5S QD QH 10H QS 6H",
    "5D AD JS 4H 8H 6C", "7H QC AS AC 2C 3D", "7C KH AH 4D JH 8C", "5H 3H 3C 7S 7D 10C"]);
  check("every deal is all 52 cards", Array.from({ length: 300 }, (_, i) => F.isState(F.deal(i * 3331 + 1))).every(Boolean));
  check("a card missing, or twice, isn't a deal", !F.isState({ ...F.deal(1), cells: [0, -1, -1, -1] }) && !F.isState({ ...F.deal(1), cols: F.deal(1).cols.map((c, i) => (i ? c : c.slice(1))) }));
  check("nor is nonsense", [null, {}, { cols: [] }, { ...F.deal(1), home: [1, 2] }].every((s) => !F.isState(s)));
});

/** Can n cards get from one column to another one at a time, through the empty cells and columns? The slow, plain way. */
function oneByOne(state, from, to, n) {
  const cards = F.cardsOf(state.cols[from].slice(-n)).reverse(); // the end of the column first
  const goal = state.cols[to] + F.colOf(cards.slice().reverse());
  const start = { cols: state.cols, cells: state.cells };
  const key = (s) => s.cols.join("/") + s.cells.slice().sort().join();
  const seen = new Set([key(start)]), todo = [start], mine = new Set(cards);
  while (todo.length) {
    const s = todo.pop();
    if (s.cols[to] === goal) return true;
    const tops = [...s.cols.map((c, i) => [i, c ? F.cardsOf(c).at(-1) : -1]), ...s.cells.map((c, i) => [CELL + i, c])];
    for (const [a, card] of tops) {
      if (!mine.has(card)) continue;
      for (let b = 0; b < HOME; b++) {
        if (a === b) continue;
        const under = b < CELL ? (s.cols[b] ? F.cardsOf(s.cols[b]).at(-1) : -1) : s.cells[b - CELL];
        if (b >= CELL ? under >= 0 : under >= 0 && !F.fits(card, under)) continue;
        if (b < CELL && b !== from && b !== to && state.cols[b]) continue; // only through empty ones
        const cols = s.cols.slice(), cells = s.cells.slice();
        if (a < CELL) cols[a] = cols[a].slice(0, -1); else cells[a - CELL] = -1;
        if (b < CELL) cols[b] += F.colOf([card]); else cells[b - CELL] = card;
        const next = { cols, cells }, k = key(next);
        if (!seen.has(k)) { seen.add(k); todo.push(next); }
      }
    }
  }
  return false;
}

section("Moves", () => {
  const bad = [];
  let looked = 0, long = 0;
  for (let game = 0; game < 60; game++) {
    let s = F.deal(1 + rand(1e6));
    for (let turn = 0; turn < 50; turn++) {
      const list = F.moves(s, true);
      if (!list.every((m) => F.legal(s, m))) bad.push("the solver has a move that isn't legal");
      const m = list[rand(list.length)];
      if (!m) break;
      s = F.apply(s, m);
      if (!F.isState(s)) { bad.push("a card was lost"); break; }
      // Runs of cards: legal exactly when there's a way to do it one by one.
      if (turn % 5) continue;
      for (let from = 0; from < 8; from++) for (let to = 0; to < 8; to++) for (let n = 2; n <= Math.min(4, F.runLength(s.cols[from])); n++) {
        const first = F.cardsOf(s.cols[from]).at(-n), under = s.cols[to] ? F.cardsOf(s.cols[to]).at(-1) : -1;
        if (from === to || (under >= 0 && !F.fits(first, under))) continue;
        looked++;
        const can = F.legal(s, { from, to, n });
        if (can) long++;
        if (can !== oneByOne(s, from, to, n)) bad.push(`${n} cards from ${from} to ${to}: ${JSON.stringify(s)}`);
      }
    }
  }
  eq("moving several cards is the same as moving them one by one", bad.slice(0, 3), []);
  check("(and that was tried enough)", looked > 200 && long > 50, `${looked}, ${long}`);
  const s = F.deal(1);
  check("not a 6 onto a 7 of its own color, nor a card from the middle", !F.legal(s, { from: 0, to: 1, n: 1 }) && !F.legal(s, { from: 0, to: CELL, n: 2 }));
});

section("Going home by itself", () => {
  const cards = (list) => F.colOf(list);
  // 2 of diamonds and 2 of clubs, with all the aces home.
  const s = { cols: [cards([4]), cards([5]), "", "", "", "", "", ""], cells: [-1, -1, -1, -1], home: [1, 1, 1, 1] };
  eq("a 2 always goes", F.homeMove(s), { from: 0, to: HOME, n: 1 });
  const three = { ...s, cols: [cards([9]), cards([4]), "", "", "", "", "", ""], home: [1, 2, 1, 1] };
  eq("a red 3 waits for the black 2s", F.homeMove({ ...three, cols: [cards([9]), cards([4, 40]), "", "", "", "", "", ""] }), null);
});

section("Solving", () => {
  const lost = [], bad = [];
  let most = 0, moves = 0;
  for (let d = 1; d <= 700; d++) {
    const t = performance.now(), { path } = F.solve(F.deal(d));
    most = Math.max(most, performance.now() - t);
    if (!path) { lost.push(d); continue; }
    if (!F.replay(F.deal(d), path)) bad.push(d);
    moves += path.length;
  }
  eq("deals 1 to 700 are all won", lost, []);
  eq("by moves that are all legal", bad, []);
  console.log(`  ${Math.round(moves / 700)} moves on average, ${Math.round(most)} ms at most`);
  const near = { cols: ["", "", "", "", "", "", "", ""], cells: [51, -1, -1, -1], home: [13, 13, 13, 12] };
  eq("one card left", F.solve(near).path, [{ from: CELL, to: HOME, n: 1 }]);
  eq("nothing left", F.solve({ ...near, cells: [-1, -1, -1, -1], home: [13, 13, 13, 13] }).path, []);
});

section("The deal nobody has won", () => {
  const { path } = F.solve(F.deal(11982), { most: 30000 });
  eq("11982 finds no way", path, null);
});

done();
