import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CANONICAL_CONFIG } from "@lucky-garage/domain";
import type { Draft } from "../draft.js";
import { StudioModel } from "../model.js";
import type { StudioModelOptions } from "../model.js";
import { StudioApp } from "./app.js";
import { STUDIO_CSS } from "./styles.js";

export interface StudioHandle {
  readonly model: StudioModel;
  destroy(): void;
}

/**
 * Mounts the studio into `container`. The page owns the service connection
 * and the report worker; the studio owns its React root, stylesheet and model.
 */
export function mountStudio(
  container: HTMLElement,
  options: StudioModelOptions & { readonly initialDraft?: Draft },
): StudioHandle {
  const style = document.createElement("style");
  style.textContent = STUDIO_CSS;
  const host = document.createElement("div");
  host.className = "lgs-host";
  container.append(style, host);
  const model = new StudioModel(options, options.initialDraft ?? structuredClone(CANONICAL_CONFIG));
  const root = createRoot(host);
  root.render(
    <StrictMode>
      <StudioApp model={model} />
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
