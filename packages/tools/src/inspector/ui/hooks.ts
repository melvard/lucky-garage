import { useSyncExternalStore } from "react";
import type { InspectorModel, InspectorState } from "../model.js";

/** Subscribes a component to the inspector model. */
export function useInspector(model: InspectorModel): InspectorState {
  return useSyncExternalStore(
    (listener) => model.subscribe(listener),
    () => model.state,
    () => model.state,
  );
}
