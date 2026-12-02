import { ART_SYMBOL_IDS, createGame } from "@lucky-garage/embed";
import type { GameHandle } from "@lucky-garage/embed";
import { createReportWorker, mountStudio, workerReporter } from "@lucky-garage/tools";
import type { RoundStatus, StudioService } from "@lucky-garage/tools";

/**
 * Platform page: the game in educational mode and the configuration studio,
 * sharing one service worker (one wallet, one configuration store). The
 * studio reaches the service through the game's client; activation takes
 * effect for the game's next round.
 */

const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id}`);
  return el;
};

const tabs = {
  play: byId("tab-play"),
  studio: byId("tab-studio"),
};
const views = { play: byId("play"), studio: byId("studio") };
type View = keyof typeof views;

const game: GameHandle = await createGame({
  container: byId("game"),
  mode: "educational",
  storageNamespace: "platform",
});
if (game.service === null) throw new Error("The platform needs the game in educational mode");
const service: StudioService = game.service;

const roundStatus: RoundStatus = {
  get open() {
    return game.snapshot.state !== "IDLE";
  },
  subscribe: (listener) => game.on("state", listener),
};

let studio: ReturnType<typeof mountStudio> | null = null;
const reporter = workerReporter(createReportWorker());

function show(view: View): void {
  for (const key of Object.keys(views) as View[]) {
    const on = key === view;
    views[key].hidden = !on;
    tabs[key].setAttribute("aria-selected", String(on));
  }
  if (view === "studio") {
    game.pause();
    studio ??= mountStudio(views.studio, {
      service,
      computeReport: reporter.computeReport,
      roundStatus,
      knownSymbolIds: new Set(ART_SYMBOL_IDS),
      storage: {
        load: () => localStorage.getItem("lucky-garage:platform:studio-draft"),
        save: (text) => {
          try {
            localStorage.setItem("lucky-garage:platform:studio-draft", text);
          } catch {
            // Storage full or disabled: the draft lasts for this page only.
          }
        },
      },
    });
  } else {
    game.resume();
  }
  history.replaceState(null, "", view === "play" ? location.pathname : `#${view}`);
}

tabs.play.addEventListener("click", () => {
  show("play");
});
tabs.studio.addEventListener("click", () => {
  show("studio");
});
show(location.hash === "#studio" ? "studio" : "play");
