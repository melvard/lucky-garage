import { useSyncExternalStore } from "react";
import type { StudioModel, StudioState } from "../model.js";

/** Subscribes a component to the studio model. */
export function useStudio(model: StudioModel): StudioState {
  return useSyncExternalStore(
    (listener) => model.subscribe(listener),
    () => model.state,
    () => model.state,
  );
}
