import { ART_SYMBOL_IDS } from "@lucky-garage/embed";
import {
  createLabWorker,
  createReportWorker,
  defaultPoolSize,
  mountInspector,
  mountLab,
  mountStudio,
  workerReporter,
} from "@lucky-garage/tools";
import type { RoundStatus } from "@lucky-garage/tools";
import { GameHost } from "./game-host.js";

/**
 * Platform page: the game in educational mode with the architecture
 * inspector beside it, the configuration studio and the mathematical
 * laboratory. All share one game service (one wallet, one configuration
 * store) through the game host, which can also restart the game as a page
 * refresh would. Activation takes effect for the game's next round. The
 * laboratory only reads configurations; its computations run on its own
 * worker pool.
 */

const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id}`);
  return el;
};

const tabs = {
  play: byId("tab-play"),
  inspector: byId("tab-inspector"),
  studio: byId("tab-studio"),
  lab: byId("tab-lab"),
};
type View = keyof typeof tabs;
const panels = { play: byId("play"), studio: byId("studio"), lab: byId("lab") };
const inspectorPane = byId("inspector");

const host = await GameHost.create(byId("game"));
const service = host.service;

const roundStatus: RoundStatus = {
  get open() {
    return host.snapshot.state !== "IDLE";
  },
  subscribe: (listener) => host.onState(listener),
};

// Testing aid: a spin that triggers free spins (debug.forceScatter). The
// round is still a real spin of the configured reels, marked as forced.
const tryScatter = byId("try-scatter") as HTMLButtonElement;
const syncTryScatter = (): void => {
  tryScatter.disabled = host.snapshot.state !== "IDLE";
};
host.onState(syncTryScatter);
syncTryScatter();
tryScatter.addEventListener("click", () => {
  tryScatter.disabled = true;
  host
    .tryScatter()
    .catch((error: unknown) => {
      console.warn("Try Scatter failed:", error);
    })
    .finally(syncTryScatter);
});

let studio: ReturnType<typeof mountStudio> | null = null;
let lab: ReturnType<typeof mountLab> | null = null;
let inspector: ReturnType<typeof mountInspector> | null = null;
const reporter = workerReporter(createReportWorker());

function show(view: View): void {
  const panel = view === "inspector" ? "play" : view;
  for (const key of Object.keys(panels) as (keyof typeof panels)[])
    panels[key].hidden = key !== panel;
  for (const key of Object.keys(tabs) as View[])
    tabs[key].setAttribute("aria-selected", String(key === view));
  inspectorPane.hidden = view !== "inspector";
  if (view === "inspector") inspector ??= mountInspector(inspectorPane, { target: host });
  if (view === "studio") {
    host.handle.pause();
    studio ??= mountStudio(panels.studio, {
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
    host.handle.pause();
    if (lab === null)
      lab = mountLab(panels.lab, {
        service,
        createWorker: createLabWorker,
        poolSize: defaultPoolSize(),
      });
    // The studio may have saved or activated versions since the last visit.
    else void lab.model.refreshVersions();
  } else {
    host.handle.resume();
  }
  history.replaceState(null, "", view === "play" ? location.pathname : `#${view}`);
}

for (const view of Object.keys(tabs) as View[]) {
  tabs[view].addEventListener("click", () => {
    show(view);
  });
}
const initial = location.hash.slice(1);
show(initial in tabs ? (initial as View) : "play");
// A link or typed URL that only changes the hash does not reload the page.
addEventListener("hashchange", () => {
  const view = location.hash.slice(1);
  if (view in tabs) show(view as View);
});

// Offline cache (docs/OFFLINE_BUILD.md); production builds only.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error: unknown) => {
    console.warn("Offline cache unavailable:", error);
  });
}
