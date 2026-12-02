/**
 * Web Worker computing the studio math report off the main thread (~0.3 s
 * for the canonical configuration). Input is a configuration that already
 * passed validation in the page; it is validated again here because a worker
 * message is untyped.
 */
import { validateConfig } from "@lucky-garage/domain";
import { studioReport } from "./report.js";

interface Request {
  readonly id: number;
  readonly config: unknown;
}

const scope = self as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<Request>) => void): void;
  postMessage(message: unknown): void;
};

scope.addEventListener("message", (event) => {
  const { id, config } = event.data;
  const result = validateConfig(config);
  if (!result.ok) {
    scope.postMessage({ id, error: "Configuration is not valid." });
    return;
  }
  try {
    scope.postMessage({ id, report: studioReport(result.config) });
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
