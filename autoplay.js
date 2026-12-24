/* The Auto button: it plays by itself until it's tapped again or there's nothing left to do.

     const auto = Autoplay(button, {
       step,      // make the next move, and return how many milliseconds to wait before the one after;
                  // return nothing to stop
       rate,      // optional: how many times normal speed to go, asked before each wait
       onChange,  // optional: called with true or false when it starts or stops
     });
     auto.on, auto.start(), auto.stop(), auto.toggle()

   It waits while a dialog is open. This file is the same in every app that has it, until Playset does. */
(function (root) {
  "use strict";

  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="go" d="M7 4.5v15l12-7.5z" /><path class="stop" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>';

  root.Autoplay = function (button, { step, rate = () => 1, onChange = () => {} }) {
    let on = false, timer = 0;

    function show() {
      button.setAttribute("aria-pressed", String(on));
    }
    function next(ms) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!on) return;
        if (button.ownerDocument.querySelector("dialog[open]")) return next(300);
        const wait = step();
        if (!on) return; // the move stopped it
        if (typeof wait === "number") next(wait / rate());
        else set(false);
      }, ms);
    }
    function set(value) {
      if (on === value) return;
      on = value;
      clearTimeout(timer);
      show();
      if (on) next(0);
      onChange(on);
    }

    button.classList.add("autoplay");
    button.innerHTML = `${ICON}Auto`;
    show();
    button.addEventListener("click", () => set(!on));
    return { get on() { return on; }, start: () => set(true), stop: () => set(false), toggle: () => set(!on) };
  };
})(window);
