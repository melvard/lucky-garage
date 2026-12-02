import { useSyncExternalStore } from "react";
import type { LabModel, LabState } from "../model.js";

/** Subscribes a component to the laboratory model. */
export function useLab(model: LabModel): LabState {
  return useSyncExternalStore(
    (listener) => model.subscribe(listener),
    () => model.state,
    () => model.state,
  );
}
