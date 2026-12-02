import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { STUDIO_CSS } from "../../studio/ui/styles.js";
import { LabModel } from "../model.js";
import type { LabModelOptions } from "../model.js";
import { LabApp } from "./app.js";
import { LAB_CSS } from "./styles.js";

export interface LabHandle {
  readonly model: LabModel;
  destroy(): void;
}

/**
 * Mounts the laboratory into `container`. The page provides the service and
 * the worker factory; the laboratory owns its React root, styles and model,
 * and terminates its workers on destroy.
 */
export function mountLab(container: HTMLElement, options: LabModelOptions): LabHandle {
  const style = document.createElement("style");
  style.textContent = STUDIO_CSS + LAB_CSS;
  const host = document.createElement("div");
  host.className = "lgl-host";
  container.append(style, host);
  const model = new LabModel(options);
  const root = createRoot(host);
  root.render(
    <StrictMode>
      <LabApp model={model} />
    </StrictMode>,
  );
  void model.load();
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
