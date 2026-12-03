import { defineGameElement } from "@lucky-garage/embed";
import type { GameHandle, LuckyGarageGameElement, TraceEntry } from "@lucky-garage/embed";

/**
 * Standalone game page, also the iframe embedding target
 * (docs/PORTFOLIO_INTEGRATION.md). Query parameters:
 * - `mode=educational` enables the service's debug requests;
 * - `inspector` opens the bare inspector log;
 * - `motion=reduced|full` overrides the system reduced-motion preference;
 * - `muted` starts muted;
 * - `mascot=rig` shows Sprocket on the in-house rig instead of Sparky (Rive);
 * - `ns=<name>` isolates storage (IndexedDB database and resume token);
 * - `sw=off` skips the page's own offline cache (a host page that
 *   precaches the game itself passes it to its iframe).
 */
defineGameElement();

const params = new URLSearchParams(location.search);
const container = document.querySelector<HTMLElement>("#game");
const log = document.querySelector<HTMLOListElement>("#inspector");
const toggle = document.querySelector<HTMLButtonElement>("#toggle-inspector");
if (!container || !log || !toggle) throw new Error("Page markup is incomplete");

const element = document.createElement("lucky-garage-game") as LuckyGarageGameElement;
element.setAttribute("mode", params.get("mode") === "educational" ? "educational" : "demo");
const motion = params.get("motion");
if (motion === "reduced" || motion === "full") {
  element.setAttribute("reduced-motion", String(motion === "reduced"));
}
if (params.has("muted")) element.setAttribute("muted", "");
if (params.get("mascot") === "rig") element.setAttribute("mascot", "rig");
const namespace = params.get("ns");
if (namespace !== null && /^[\w-]{1,40}$/.test(namespace))
  element.setAttribute("storage-namespace", namespace);
container.appendChild(element);

// Offline cache (docs/OFFLINE_BUILD.md). Production builds only: the dev
// server has no service worker, and a stale one would serve old modules.
if (import.meta.env.PROD && params.get("sw") !== "off" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error: unknown) => {
    console.warn("Offline cache unavailable:", error);
  });
}

const MAX_LINES = 300;
const setInspector = (open: boolean): void => {
  document.body.classList.toggle("inspecting", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "Hide inspector log" : "Show inspector log";
};
setInspector(params.has("inspector"));
toggle.addEventListener("click", () => {
  setInspector(!document.body.classList.contains("inspecting"));
});

element.addEventListener("ready", (event) => {
  const game = (event as CustomEvent<GameHandle>).detail;
  game.on("trace", (entry) => {
    const item = document.createElement("li");
    item.className = entry.source;
    item.textContent = formatTrace(entry);
    log.appendChild(item);
    while (log.childElementCount > MAX_LINES) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  });
});
element.addEventListener("game-error", (event) => {
  const message = (event as CustomEvent<unknown>).detail;
  container.textContent = `The game could not start: ${String(message)}`;
});

const json = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? `${v.toString()}n` : v));

function formatTrace(entry: TraceEntry): string {
  const time = new Date(entry.at).toISOString().slice(11, 23);
  switch (entry.source) {
    case "client": {
      const t = entry.transition;
      return `${time} client    ${t.from} → ${t.to} (${t.event}${t.errorKind ? `, ${t.errorKind}` : ""})`;
    }
    case "transport": {
      const d = entry.diagnostic;
      switch (d.type) {
        case "sent":
          return `${time} request   ${d.requestType} #${d.reqId}`;
        case "received":
          return `${time} response  ${d.requestType} #${d.reqId} ${d.ok ? "ok" : `error ${d.error?.code ?? ""}`} ${d.latencyMs} ms`;
        case "timeout":
          return `${time} timeout   ${d.requestType} #${d.reqId}`;
        case "ignored":
          return `${time} ignored   #${d.reqId} (${d.reason})`;
      }
      return `${time} transport ${json(d)}`; // unreachable; keeps future diagnostic types visible
    }
    case "service": {
      const e = entry.event;
      switch (e.type) {
        case "round.transition":
          return `${time} service   round ${e.roundId}: ${e.from} → ${e.to} (${e.event})`;
        case "ledger.entry":
          return `${time} service   ledger #${e.entry.seq} ${e.entry.kind} ${e.entry.amount.toString()} → ${e.entry.balanceAfter.toString()}`;
        case "request.handled":
          return `${time} service   handled ${e.requestType} ${e.ok ? "ok" : (e.code ?? "error")}${e.replayed ? " (replayed)" : ""}`;
        case "config.activated":
          return `${time} service   config activated ${e.summary.title} v${e.summary.version} (${e.summary.hash.slice(0, 12)})`;
        case "fault.triggered":
          return `${time} service   fault triggered: ${e.kind}`;
      }
    }
  }
}
