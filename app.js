/* FreeCell: the page. The rules and the solver are in freecell.js. */
(() => {
  "use strict";
  const F = window.FreeCell;
  const { CELL, HOME } = F;
  const STORAGE_KEY = "freecell";
  const $ = (id) => document.getElementById(id);
  const boardEl = $("board");
  const rate = () => window.AnimationSpeed?.rate() ?? 1;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const randomNumber = () => 1 + Math.floor(Math.random() * 1000000);
  const newGame = (number) => ({ number, start: F.deal(number), now: F.deal(number), moves: 0 });

  /** A saved game made safe, or null. */
  function normalize(s) {
    if (!s || typeof s !== "object" || !F.isState(s.now) || !F.isState(s.start)) return null;
    return { number: Number.isInteger(s.number) && s.number > 0 ? s.number : 0, start: s.start, now: s.now, moves: Number.isInteger(s.moves) && s.moves >= 0 ? s.moves : 0 };
  }

  const saved = Playset.store.read(STORAGE_KEY) || {};
  let game = normalize(saved.game) || newGame(randomNumber());
  let history = Playset.store.history(400, saved.history, normalize);
  let again = saved.again === true;  // deal another when it's won
  let hints = saved.hints !== false; // show the best move
  let entering = null;               // your own deal, so far: a list of cards
  let picked = null;                 // { from, n }
  let path = null;                   // the moves that win from here, or null while it's being worked out
  let search = null, stuck = "";     // the search going on; "no" (there's no way) or "unsure" when it found nothing

  function save() {
    Playset.store.write(STORAGE_KEY, { game, history: history.list, again, hints }, { shrink: () => history.halve() });
  }

  /* ---------- the way to win ---------- */

  let thinking = 0;
  function think() {
    clearTimeout(thinking);
    path = null;
    stuck = "";
    search = null;
    if (F.won(game.now)) { path = []; return; }
    search = F.solver(game.now);
    const go = () => {
      if (!search.step(12)) { thinking = setTimeout(go, 0); return; }
      path = search.path;
      if (!path) stuck = search.proven ? "no" : "unsure";
      search = null;
      render();
    };
    go();
  }

  /* ---------- moving ---------- */

  /** Make some moves, one after another. `way` is what's left of the winning path after them, if they're on it. */
  function play(list, way = null, origin = null) {
    if (!list.length) return 0;
    history.push(game);
    picked = null;
    let now = game.now;
    const flights = []; // [{ cards, at }]: what moves, and in which turn
    list.forEach((move, k) => {
      const cards = move.from >= CELL ? [F.top(now, move.from)] : F.cardsOf(now.cols[move.from].slice(-move.n));
      flights.push({ cards, at: k });
      now = F.apply(now, move);
    });
    game = { ...game, now, moves: game.moves + list.length };
    save();
    if (way) { path = way; stuck = ""; } else think();
    const time = render({ flights, origin });
    if (F.won(now)) {
      celebrate(time);
      if (again && !auto.on) { ready = performance.now() + time + 100; auto.start(); } // Auto deals the next one
    }
    return time;
  }

  /** A move of the player's, then every card that can go home for nothing. */
  function make(move, origin) {
    if (!F.legal(game.now, move)) return false;
    const list = [move];
    let now = F.apply(game.now, move);
    for (let m = F.homeMove(now); m; m = F.homeMove(now)) { list.push(m); now = F.apply(now, m); }
    play(list, null, origin);
    return true;
  }

  /** The best move, with the cards that go home right after it. */
  function best() {
    if (!path || !path.length) return 0;
    let n = 1;
    while (n < path.length && path[n].to === HOME) n++;
    return play(path.slice(0, n), path.slice(n));
  }

  let ready = 0; // when the cards have settled, and Auto may go on
  const nextDeal = () => { ready = performance.now() + deal(newGame(randomNumber())) + 250; };
  const auto = Playset.autoplay($("auto"), {
    rate,
    step() {
      const left = ready - performance.now();
      if (left > 0) return left * rate();
      if (entering || F.won(game.now)) return undefined;
      if (search) return 60;
      if (!path) return undefined;
      return best() * rate() + 170; // (the time it takes comes back at the speed it plays)
    },
    again: () => again && !entering && F.won(game.now),
    restart: nextDeal,
    pause: 3600,
    onChange(on) {
      if (on && F.won(game.now)) {
        if (performance.now() >= ready) nextDeal();
        return;
      }
      picked = null;
      render();
    },
  });

  /** A deal of the player's choosing. */
  function start(next) {
    auto.stop();
    return deal(next);
  }

  function deal(next) {
    entering = picked = null;
    game = next;
    history = Playset.store.history(400);
    save();
    think();
    return render({ dealt: true });
  }

  /* ---------- drawing ---------- */

  const PLACES = [];
  for (let k = 0; k < 16; k++) {
    // Columns 0 to 7, free cells 8 to 11, and home for each suit 12 to 15.
    const el = document.createElement("button");
    el.type = "button";
    el.className = "place" + (k >= HOME ? " home" : k >= CELL ? " cell" : "");
    el.style.setProperty("--x", k % 8);
    el.style.setProperty("--y", k >= CELL ? 0 : 1);
    if (k >= HOME) el.textContent = F.SUITS[k - HOME];
    el.dataset.place = k;
    boardEl.append(el);
    PLACES.push(el);
  }
  const CARDS = Array.from({ length: 52 }, (_, c) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "card" + (F.red(c) ? " red" : "");
    el.innerHTML = `<span class="corner">${F.RANKS[F.rank(c)]}<i>${F.SUITS[F.suit(c)]}</i></span><span class="big" aria-hidden="true">${F.SUITS[F.suit(c)]}</span>`;
    el.dataset.card = c;
    boardEl.append(el);
    return el;
  });

  let where = []; // for each card: { place, i, n }: where it is, how far up, and how many come with it
  let moving = [];
  const stopMoving = () => { moving.forEach((a) => a.cancel()); moving = []; };
  const ROOM = 11; // strips a column can show before its cards close up

  /** The state on the board: the game's, or the deal being put in. */
  function shownState() {
    if (!entering) return game.now;
    const cols = Array(8).fill("");
    entering.forEach((c, i) => { cols[i % 8] += F.colOf([c]); });
    return { cols, cells: [-1, -1, -1, -1], home: [0, 0, 0, 0] };
  }

  function layout(state) {
    where = Array(52).fill(null);
    state.cols.forEach((col, place) => {
      const cards = F.cardsOf(col), run = F.runLength(col), strip = Math.min(1, ROOM / Math.max(1, cards.length - 1));
      cards.forEach((c, i) => { where[c] = { place, i, x: place, y: i * strip, top: 1, n: cards.length - i <= run ? cards.length - i : 0, last: i === cards.length - 1 }; });
    });
    state.cells.forEach((c, k) => { if (c >= 0) where[c] = { place: CELL + k, i: 0, x: k, y: 0, top: 0, n: 1, last: true }; });
    state.home.forEach((n, s) => { for (let r = 0; r < n; r++) where[r * 4 + s] = { place: HOME + s, i: r, x: 4 + s, y: 0, top: 0, n: 0, last: r === n - 1 }; });
  }

  /** Draw it all; returns how long the moves take to show, in milliseconds. */
  function render({ flights = null, origin = null, dealt = false } = {}) {
    const state = shownState(), animate = (flights || dealt) && !still() && !document.hidden;
    const before = animate ? origin || CARDS.map((el) => el.getBoundingClientRect()) : null;
    if (flights || dealt || entering) stopMoving();
    layout(state);
    CARDS.forEach((el, c) => {
      const w = where[c];
      el.hidden = !w;
      if (!w) return;
      el.style.setProperty("--x", w.x);
      el.style.setProperty("--y", w.top);
      el.style.setProperty("--strip", w.y);
      el.style.zIndex = w.i + 1;
      const on = picked && w.place === picked.from && w.n && w.n <= picked.n;
      el.classList.toggle("picked", !!on);
      el.classList.toggle("free", w.n > 0 && !entering);
      el.classList.toggle("under", !w.last);
      el.setAttribute("aria-label", `${F.nameOf(c)}, ${placeName(w.place)}${on ? ", picked up" : ""}`);
    });
    PLACES.forEach((el, k) => {
      const to = Math.min(k, HOME), cards = where.filter((w) => w && w.place === k).length;
      const right = k < HOME || !picked || F.suit(F.top(state, picked.from)) === k - HOME;
      const can = !!picked && right && F.legal(state, { from: picked.from, to, n: picked.n });
      el.classList.toggle("can", can);
      el.disabled = cards > 0 || entering !== null;
      el.setAttribute("aria-label", `${placeName(k)}, empty${can ? ", move here" : ""}`);
      const last = CARDS.find((_, c) => where[c] && where[c].place === k && where[c].last);
      if (last) last.classList.toggle("can", can);
      CARDS.forEach((c, i) => { if (where[i] && where[i].place === k && !where[i].last) c.classList.remove("can"); });
    });
    markBest(state);
    renderText();
    if (!animate) return 0;

    const zoom = boardEl.offsetWidth ? boardEl.getBoundingClientRect().width / boardEl.offsetWidth : 1;
    const time = 260 / rate(), gap = 85 / rate();
    const fly = (c, delay, z) => {
      const el = CARDS[c], a = before[c], b = el.getBoundingClientRect();
      const x = (a.left - b.left) / zoom, y = (a.top - b.top) / zoom;
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
      moving.push(el.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 100 + z }, { transform: "none", zIndex: 100 + z }], { duration: time, delay, easing: "ease-in-out", fill: "backwards" }));
    };
    if (dealt) {
      const from = boardEl.getBoundingClientRect(), one = CARDS[0].getBoundingClientRect();
      game.now.cols.forEach((col, k) => F.cardsOf(col).forEach((c, i) => {
        const el = CARDS[c], b = el.getBoundingClientRect(), at = i * 8 + k;
        moving.push(el.animate([{ transform: `translate(${(from.left + from.width / 2 - one.width / 2 - b.left) / zoom}px, ${(from.bottom - b.top) / zoom}px)` }, { transform: "none" }], { duration: time, delay: (at * 14) / rate(), easing: "ease-out", fill: "backwards" }));
      }));
      return time + (52 * 14) / rate();
    }
    flights.forEach(({ cards, at }) => cards.forEach((c, k) => fly(c, at ? time * 0.6 + (at - 1) * gap : 0, at * 13 + k)));
    return time + (flights.length > 1 ? time * 0.6 + (flights.length - 2) * gap : 0);
  }

  /** Won: every card leaps off its pile and comes back. */
  function celebrate(after) {
    if (still() || document.hidden) return;
    const w = boardEl.offsetWidth, h = boardEl.offsetHeight;
    CARDS.forEach((el, c) => {
      const order = (12 - F.rank(c)) * 4 + F.suit(c), x = (Math.random() - 0.65) * w * 0.9, spin = (Math.random() - 0.5) * 300;
      moving.push(el.animate([
        { transform: "none", zIndex: 60 + order, easing: "cubic-bezier(.2,.6,.4,1)" },
        { transform: `translate(${x * 0.5}px, ${h * 0.12}px) rotate(${spin * 0.4}deg)`, zIndex: 60 + order, offset: 0.25, easing: "cubic-bezier(.6,0,.9,.6)" },
        { transform: `translate(${x}px, ${h * 0.78}px) rotate(${spin}deg)`, zIndex: 60 + order, offset: 0.6, easing: "ease-in-out" },
        { transform: "none", zIndex: 60 + order },
      ], { duration: 1500, delay: after + order * 28 }));
    });
  }

  const placeName = (k) => (k >= HOME ? `home for ${["clubs", "diamonds", "hearts", "spades"][k - HOME]}` : k >= CELL ? `free cell ${k - CELL + 1}` : `column ${k + 1}`);

  /** Ring the card to move, and where it goes. */
  function markBest(state) {
    const move = hints && !entering && !picked && !auto?.on && path && path[0];
    const target = move ? (move.to === HOME ? HOME + F.suit(F.top(state, move.from)) : move.to) : -1;
    CARDS.forEach((el, c) => {
      const w = where[c];
      el.classList.toggle("best", !!move && !!w && w.place === move.from && w.n > 0 && w.n <= move.n);
      el.classList.toggle("goal", !!w && w.place === target && w.last);
    });
    PLACES.forEach((el, k) => el.classList.toggle("goal", k === target && el.disabled === false));
  }

  function moveText(state, { from, to, n }) {
    const card = from >= CELL ? F.top(state, from) : F.cardsOf(state.cols[from]).at(-n), under = to < CELL && state.cols[to] ? F.top(state, to) : -1;
    const what = F.face(card) + (n > 1 ? ` and ${n - 1} more` : "");
    return to === HOME ? `${what} home` : to >= CELL ? `${what} to a free cell` : under >= 0 ? `${what} onto ${F.face(under)}` : `${what} to an empty column`;
  }

  function renderText() {
    const over = F.won(game.now), move = path && path[0], state = game.now;
    $("entry").hidden = !entering;
    $("doing").hidden = $("tools").hidden = !!entering;
    $("status").setAttribute("aria-live", auto?.on ? "off" : "polite");
    if (entering) {
      const n = entering.length;
      $("status").textContent = n < 52 ? `Column ${(n % 8) + 1}, row ${Math.floor(n / 8) + 1}` : "All 52 are in";
      $("hint").textContent = "Tap the cards in the order they lie: along the top row, then the next row down.";
      $("pad").querySelectorAll("button").forEach((b) => { b.disabled = entering.includes(+b.dataset.card); });
      $("entry-undo").disabled = !n;
      $("entry-done").disabled = n < 52;
      return;
    }
    $("status").textContent = over ? `Won in ${game.moves} moves!` : game.number ? `Deal ${game.number}` : "Your own deal";
    const left = path ? path.length : 0;
    $("hint").textContent = over ? "Every card is home."
      : !hints && !auto?.on ? (game.moves ? `${game.moves} ${game.moves === 1 ? "move" : "moves"} so far.` : "Every suit goes home, from the ace up to the king.")
      : stuck === "no" ? "There's no way to win from here. Undo to go back."
        : stuck ? (game.moves ? "I can't find a way to win from here. Try Undo." : "I can't find a way to win this one. A few deals have none.")
          : !path ? "Working it out…"
            : `${game.moves ? `${game.moves} ${game.moves === 1 ? "move" : "moves"} made. ` : ""}It can be won in ${left} ${game.moves ? "more" : "moves"}.`;
    $("best").hidden = !hints;
    $("best").disabled = !move || !!auto?.on;
    $("best").textContent = over ? "Done" : move ? moveText(state, move) : stuck ? "No way found" : "Thinking…";
    $("undo").disabled = !history.canUndo();
    $("restart").disabled = !game.moves;
    if (document.activeElement !== $("number")) $("number").value = game.number || "";
    $("again").checked = again;
    $("hints").checked = hints;
  }

  /* ---------- playing by hand ---------- */

  /** Pick up a card, with the ones on it; the same one again sends it where it's most use. */
  function tapCard(c) {
    const w = where[c];
    if (!w || entering) return;
    auto.stop();
    if (picked) {
      if (w.place === picked.from && w.n === picked.n) return sendAway();
      if (make({ from: picked.from, to: Math.min(w.place, HOME), n: picked.n })) return;
    }
    picked = w.n ? { from: w.place, n: w.n } : null;
    render();
  }

  function tapPlace(k) {
    if (entering || !picked) return;
    if (!make({ from: picked.from, to: Math.min(k, HOME), n: picked.n })) { picked = null; render(); }
  }

  function sendAway() {
    const { from, n } = picked, state = game.now;
    const tries = [HOME], cell = state.cells.indexOf(-1), empty = state.cols.indexOf("");
    if (hints && path && path[0] && path[0].from === from && path[0].n === n) tries.push(path[0].to);
    state.cols.forEach((col, k) => { if (col) tries.push(k); });
    if (from < CELL && cell >= 0) tries.push(CELL + cell);
    if (empty >= 0) tries.push(empty);
    for (const to of tries) if (make({ from, to, n })) return;
    picked = null;
    render();
  }

  // Dragging: the cards follow the finger, and land on the nearest place that will have them.
  let drag = null, dragged = false;
  boardEl.addEventListener("pointerdown", (e) => {
    dragged = false;
    const el = e.target.closest(".card"), w = el && where[+el.dataset.card];
    if (!w || !w.n || entering || e.button) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: w.place, n: w.n, cards: null };
  });
  boardEl.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.cards) {
      if (Math.hypot(dx, dy) < 6) return;
      auto.stop();
      picked = { from: drag.from, n: drag.n };
      stopMoving();
      render();
      drag.cards = CARDS.filter((_, c) => where[c] && where[c].place === drag.from && where[c].n && where[c].n <= drag.n);
      drag.zoom = boardEl.getBoundingClientRect().width / boardEl.offsetWidth;
      boardEl.setPointerCapture(e.pointerId);
      dragged = true;
    }
    drag.cards.forEach((el) => { el.style.transform = `translate(${dx / drag.zoom}px, ${dy / drag.zoom}px)`; el.classList.add("held"); });
  });
  function drop(e, land) {
    if (!drag || e.pointerId !== drag.id) return;
    const { cards, from, n } = drag;
    drag = null;
    if (!cards) return;
    const origin = CARDS.map((el) => el.getBoundingClientRect()), first = cards.reduce((a, b) => (where[+a.dataset.card].i < where[+b.dataset.card].i ? a : b)).getBoundingClientRect();
    cards.forEach((el) => { el.style.transform = ""; el.classList.remove("held"); });
    picked = null;
    if (land) {
      const x = first.left + first.width / 2, y = first.top + first.height / 2;
      const spots = PLACES.map((el, k) => ({ k, r: el.getBoundingClientRect() }))
        .filter(({ k }) => k !== from && F.legal(game.now, { from, to: Math.min(k, HOME), n }))
        .map(({ k, r }) => ({ k, d: Math.abs(x - r.left - r.width / 2) / r.width + (k >= CELL ? Math.max(0, y - r.bottom) : Math.max(0, r.top - y)) / r.height }))
        .sort((a, b) => a.d - b.d);
      if (spots.length && spots[0].d < 0.9 && make({ from, to: Math.min(spots[0].k, HOME), n }, origin)) return;
    }
    render({ flights: [{ cards: cards.map((el) => +el.dataset.card), at: 0 }], origin }); // back where it was
  }
  boardEl.addEventListener("pointerup", (e) => drop(e, true));
  boardEl.addEventListener("pointercancel", (e) => drop(e, false));

  boardEl.addEventListener("click", (e) => {
    if (dragged) { dragged = false; return; }
    const card = e.target.closest(".card"), place = e.target.closest(".place");
    if (card) tapCard(+card.dataset.card);
    else if (place) tapPlace(+place.dataset.place);
  });

  /** Arrow keys go to the nearest card or place that way. */
  const DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  boardEl.addEventListener("keydown", (e) => {
    const dir = DIRS[e.key], from = e.target.closest("button");
    if (!dir || !from || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top]; };
    const [x, y] = mid(from);
    let best = null, least = Infinity;
    for (const el of [...CARDS, ...PLACES]) {
      const w = el.dataset.card && where[+el.dataset.card];
      if (el === from || el.hidden || el.disabled || (w && w.place >= HOME && !w.last)) continue;
      const [a, b] = mid(el), along = (a - x) * dir[0] + (b - y) * dir[1], aside = Math.abs(dir[0] ? b - y : a - x);
      if (along > 2 && along + aside * 3 < least) { best = el; least = along + aside * 3; }
    }
    if (best) best.focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open]") && picked) { picked = null; render(); }
  });

  /* ---------- the rest of the page ---------- */

  $("best").addEventListener("click", best);
  $("undo").addEventListener("click", () => {
    if (!history.canUndo()) return;
    auto.stop();
    game = history.undo();
    picked = null;
    stopMoving();
    save();
    think();
    render();
  });
  $("restart").addEventListener("click", () => start({ ...game, now: game.start, moves: 0 }));
  $("new").addEventListener("click", () => { const on = auto.on; auto.stop(); nextDeal(); if (on) auto.start(); });
  const goTo = () => {
    const n = Math.floor(+$("number").value);
    if (n >= 1 && n <= 9999999 && n !== game.number) start(newGame(n));
    else renderText();
  };
  $("number").addEventListener("change", goTo);
  $("number").addEventListener("keydown", (e) => { if (e.key === "Enter") $("number").blur(); });
  $("again").addEventListener("change", (e) => { again = e.target.checked; save(); });
  $("hints").addEventListener("change", (e) => { hints = e.target.checked; save(); render(); });

  // Your own deal, a card at a time.
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) {
    const c = r * 4 + s;
    $("pad").insertAdjacentHTML("beforeend", `<button type="button" class="${F.red(c) ? "red" : ""}" data-card="${c}" aria-label="${F.nameOf(c)}">${F.RANKS[r]}<span>${F.SUITS[s]}</span></button>`);
  }
  $("enter").addEventListener("click", () => {
    auto.stop();
    entering = [];
    picked = null;
    render();
    boardEl.scrollIntoView({ block: "nearest" });
  });
  $("pad").addEventListener("click", (e) => {
    const b = e.target.closest("[data-card]");
    if (!b || !entering || entering.length > 51) return;
    entering.push(+b.dataset.card);
    if (entering.length === 51) entering.push(CARDS.findIndex((_, c) => !entering.includes(c))); // only one is left
    render();
  });
  $("entry-undo").addEventListener("click", () => { entering.splice(entering.length === 52 ? -2 : -1); render(); });
  $("entry-cancel").addEventListener("click", () => { entering = null; render(); });
  $("entry-done").addEventListener("click", () => {
    const state = shownState();
    if (F.isState(state)) start({ number: 0, start: state, now: state, moves: 0 });
  });

  window.FreeCellApp = { get game() { return game; }, get path() { return path; }, get where() { return where; }, start, newGame, best, auto };
  think();
  render();
})();
