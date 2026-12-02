/** Web Worker entry of the laboratory pool (see pool.ts and handler.ts). */
import { createLabHandler } from "./handler.js";
import type { FromWorker, LabResult, LabTask, ToWorker } from "./protocol.js";

const scope = self as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<ToWorker>) => void): void;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
};

let handle: ((task: LabTask) => { result: LabResult; transfer: ArrayBuffer[] }) | null = null;

scope.addEventListener("message", (event) => {
  const message = event.data;
  try {
    if (message.type === "init") {
      handle = createLabHandler(message.config);
      scope.postMessage({ type: "ready" });
      return;
    }
    if (handle === null) throw new Error("Worker not initialised");
    const { result, transfer } = handle(message.task);
    scope.postMessage({ type: "result", result }, transfer);
  } catch (error) {
    scope.postMessage({
      type: "error",
      id: message.type === "task" ? message.task.id : null,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
