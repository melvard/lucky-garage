// @ts-check
/**
 * Host page script of the portfolio example (docs/PORTFOLIO_INTEGRATION.md).
 * Plain JavaScript, no build step: it only uses the public embed contract —
 * attributes, the `ready` / `game-error` events and the handle's `on()`.
 */

/**
 * The part of the game handle this page uses.
 * @typedef {{
 *   on(event: "round", listener: (round: { id: string; winCoins: number }) => void): () => void;
 * }} GameHandleLike
 */

/** @param {string} id */
const byId = (id) => {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`Missing #${id}`);
  return element;
};

const frame = byId("wc-frame");
const game = byId("wc-game");
const muteButton = byId("wc-mute");
const mountButton = byId("wc-mount");
const events = byId("wc-events");

const MAX_EVENTS = 6;
/** @param {string} text */
function logEvent(text) {
  const item = document.createElement("li");
  item.textContent = `${new Date().toLocaleTimeString()} — ${text}`;
  events.prepend(item);
  while (events.childElementCount > MAX_EVENTS) events.lastElementChild?.remove();
}

game.addEventListener("ready", (event) => {
  const handle = /** @type {CustomEvent<GameHandleLike>} */ (event).detail;
  logEvent("ready");
  // The element destroys the handle (and its listeners) when it is removed.
  handle.on("round", (round) => {
    const result = round.winCoins > 0 ? `win ${String(round.winCoins)} coins` : "no win";
    logEvent(`round ${round.id.replace(/^round_/, "").slice(0, 8)} closed, ${result}`);
  });
});
game.addEventListener("game-error", (event) => {
  logEvent(`could not start: ${String(/** @type {CustomEvent<unknown>} */ (event).detail)}`);
});

// Attributes are the element's host API: `muted` is live.
muteButton.addEventListener("click", () => {
  const muted = !game.hasAttribute("muted");
  game.toggleAttribute("muted", muted);
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.textContent = muted ? "Sound off" : "Sound on";
});

// Removing the element destroys the instance (worker, WebGL context, audio,
// listeners); adding it again starts a new one on the same storage, which
// resumes any round that was in progress.
mountButton.addEventListener("click", () => {
  if (game.isConnected) {
    game.remove();
    mountButton.textContent = "Add the game again";
    logEvent("removed");
  } else {
    frame.append(game);
    mountButton.textContent = "Remove the game";
  }
});

// Offline after the first visit (docs/OFFLINE_BUILD.md). Service workers
// need http(s) or localhost; `file://` is not supported.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((/** @type {unknown} */ error) => {
    console.warn("Offline cache unavailable:", error);
  });
}
