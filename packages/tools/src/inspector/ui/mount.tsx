import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CHART_CSS } from "../../lab/ui/styles.js";
import { STUDIO_CSS } from "../../studio/ui/styles.js";
import { InspectorModel } from "../model.js";
import type { InspectorModelOptions } from "../model.js";
import { InspectorApp } from "./app.js";
import { INSPECTOR_CSS } from "./styles.js";

export interface InspectorHandle {
  readonly model: InspectorModel;
  destroy(): void;
}

/**
 * Mounts the inspector into `container`. It starts observing immediately
 * (the game's trace buffer replays start-up), and stops on destroy.
 */
export function mountInspector(
  container: HTMLElement,
  options: InspectorModelOptions,
): InspectorHandle {
  const style = document.createElement("style");
  style.textContent = STUDIO_CSS + CHART_CSS + INSPECTOR_CSS;
  const host = document.createElement("div");
  host.className = "lgi-host";
  container.append(style, host);
  const model = new InspectorModel(options);
  const root = createRoot(host);
  root.render(
    <StrictMode>
      <InspectorApp model={model} />
    </StrictMode>,
  );
  void model.refresh();
  return {
    model,
    destroy: () => {
      root.unmount();
      model.dispose();
      style.remove();
      host.remove();
    },
  };
}
