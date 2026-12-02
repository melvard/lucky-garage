import { ART_SYMBOL_IDS, createGame } from "@lucky-garage/embed";
import type { GameHandle } from "@lucky-garage/embed";
import {
  createLabWorker,
  createReportWorker,
  defaultPoolSize,
  mountLab,
  mountStudio,
  workerReporter,
} from "@lucky-garage/tools";
import type { RoundStatus, StudioService } from "@lucky-garage/tools";

/**
 * Platform page: the game in educational mode, the configuration studio and
 * the mathematical laboratory, sharing one service worker (one wallet, one
 * configuration store). The studio and the laboratory reach the service
 * through the game's client; activation takes effect for the game's next
 * round. The laboratory only reads configurations; its computations run on
 * its own worker pool.
 */

const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id}`);
  return el;
};

const tabs = {
  play: byId("tab-play"),
  studio: byId("tab-studio"),
  lab: byId("tab-lab"),
};
const views = { play: byId("play"), studio: byId("studio"), lab: byId("lab") };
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
let lab: ReturnType<typeof mountLab> | null = null;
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
  } else if (view === "lab") {
    game.pause();
    if (lab === null)
      lab = mountLab(views.lab, {
        service,
        createWorker: createLabWorker,
        poolSize: defaultPoolSize(),
      });
    // The studio may have saved or activated versions since the last visit.
    else void lab.model.refreshVersions();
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
tabs.lab.addEventListener("click", () => {
  show("lab");
});
show(location.hash === "#studio" ? "studio" : location.hash === "#lab" ? "lab" : "play");
