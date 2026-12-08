import { useEffect, useRef, useState } from "react";
import type { CapturedCallData, FrameCaptureData } from "../target.js";
import type { InspectorModel, InspectorState } from "../model.js";

/** Short description of one recorded call. */
export function describeCall(call: CapturedCallData): string {
  const where = call.target === null ? "screen" : `offscreen #${call.target}`;
  if (call.kind === "clear") return `clear · ${where}`;
  const what =
    call.mode === "triangles" || call.mode === "triangle strip" || call.mode === "triangle fan"
      ? `${call.primitives.toLocaleString("en-US")} triangles`
      : `${call.primitives.toLocaleString("en-US")} ${call.mode ?? "primitives"}`;
  const instances = call.instances > 1 ? ` × ${call.instances} instances` : "";
  return `${call.method} · ${what}${instances} · ${where}`;
}

const textureList = (ids: readonly number[]): string =>
  ids.length === 0 ? "—" : ids.map((id) => `#${id}`).join(", ");

/** Totals for the capture's summary line. */
export function captureSummary(capture: FrameCaptureData): {
  readonly clears: number;
  readonly triangles: number;
  readonly toScreen: number;
  readonly offscreen: number;
} {
  let clears = 0;
  let triangles = 0;
  let toScreen = 0;
  let offscreen = 0;
  for (const call of capture.calls) {
    if (call.kind === "clear") {
      clears += 1;
      continue;
    }
    if (call.mode?.startsWith("triangle") === true) triangles += call.primitives;
    if (call.target === null) toScreen += 1;
    else offscreen += 1;
  }
  return { clears, triangles, toScreen, offscreen };
}

/** The screen preview after one call, with the area it changed outlined. */
function StepPreview({
  capture,
  call,
}: {
  readonly capture: FrameCaptureData;
  readonly call: CapturedCallData;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    const image = capture.snapshots[call.snapshot];
    if (ctx === null || ctx === undefined || image === undefined) return;
    ctx.putImageData(image, 0, 0);
    const r = call.changed;
    if (r === null) return;
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#e74c3c";
    ctx.strokeRect(r.x - 1, r.y - 1, r.width + 2, r.height + 2);
  }, [capture, call]);
  return (
    <canvas
      ref={ref}
      className="lgi-frame"
      width={capture.width}
      height={capture.height}
      role="img"
      aria-label={`Screen after call ${call.index + 1}: ${describeCall(call)}`}
    />
  );
}

export function FramePanel({
  model,
}: {
  readonly model: InspectorModel;
  readonly state: InspectorState;
}) {
  const [capture, setCapture] = useState<FrameCaptureData | null>(() => model.lastCapture);
  const [step, setStep] = useState(() => Math.max(0, (model.lastCapture?.calls.length ?? 1) - 1));
  const [error, setError] = useState<string | null>(null);

  const run = (): void => {
    try {
      const result = model.captureFrame();
      if (result === null) {
        setError("This game cannot capture frames (it needs WebGL and educational mode).");
        return;
      }
      setError(null);
      setCapture(result);
      setStep(Math.max(0, result.calls.length - 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const call = capture?.calls[step];
  const totals = capture === null ? null : captureSummary(capture);
  return (
    <section aria-labelledby="lgi-frame">
      <h2 id="lgi-frame">Draw-call debugger</h2>
      <p className="lgs-note">
        Renders one frame now and records every WebGL draw and clear: the shader, textures, blend
        mode and render target each used, why it could not join the previous draw, and the screen
        after it. Step through the calls to watch the frame being built. Textures and shaders are
        numbered within the capture. Pixi's batch shader has up to 16 texture slots; slots a call
        does not use can still hold textures from earlier calls.
      </p>
      <p>
        <button type="button" className="lgs-primary" onClick={run}>
          {capture === null ? "Capture frame" : "Capture again"}
        </button>
      </p>
      {error !== null && (
        <p className="lgs-message lgs-error" role="alert">
          {error}
        </p>
      )}
      {capture !== null && totals !== null && (
        <>
          <dl className="lgs-stats">
            <dt>Draw calls</dt>
            <dd>
              {capture.drawCalls} ({totals.toScreen} to the screen, {totals.offscreen} offscreen)
            </dd>
            <dt>Clears</dt>
            <dd>{totals.clears}</dd>
            <dt>Triangles</dt>
            <dd>{totals.triangles.toLocaleString("en-US")}</dd>
            <dt>Shaders · textures · offscreen targets</dt>
            <dd>
              {capture.shaders} · {capture.textures} · {capture.offscreenTargets}
            </dd>
            <dt>Capture time</dt>
            <dd>{capture.captureMs.toFixed(0)} ms</dd>
          </dl>
          {call !== undefined && (
            <div className="lgi-stepper">
              <StepPreview capture={capture} call={call} />
              <div className="lgi-step-controls">
                <button
                  type="button"
                  disabled={step === 0}
                  onClick={() => {
                    setStep(step - 1);
                  }}
                >
                  ◀ Previous
                </button>
                <input
                  type="range"
                  min={0}
                  max={capture.calls.length - 1}
                  value={step}
                  aria-label="Call"
                  onChange={(e) => {
                    setStep(Number(e.currentTarget.value));
                  }}
                />
                <button
                  type="button"
                  disabled={step === capture.calls.length - 1}
                  onClick={() => {
                    setStep(step + 1);
                  }}
                >
                  Next ▶
                </button>
              </div>
              <p className="lgi-step-label" aria-live="polite">
                <strong>
                  Call {step + 1} of {capture.calls.length}
                </strong>{" "}
                · {describeCall(call)}
              </p>
              {call.kind === "draw" && (
                <p className="lgs-note">
                  Shader #{call.program ?? "—"} · textures bound {textureList(call.textures)} ·
                  blend {call.blend}
                  {call.masked ? " · masked" : ""}. New call because: {call.reasons.join("; ")}.
                  {call.target !== null
                    ? " Drawn into an offscreen texture, so the screen does not change yet."
                    : call.changed === null
                      ? " No visible change on the screen."
                      : ""}
                </p>
              )}
            </div>
          )}
          <div className="lgi-calls">
            <table className="lgs-table lgs-compact">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Call</th>
                  <th scope="col">Shader</th>
                  <th scope="col">Textures bound</th>
                  <th scope="col">Blend</th>
                  <th scope="col">Why a new call</th>
                </tr>
              </thead>
              <tbody>
                {capture.calls.map((c) => (
                  <tr
                    key={c.index}
                    className={c.index === step ? "lgi-selected" : undefined}
                    onClick={() => {
                      setStep(c.index);
                    }}
                  >
                    <th scope="row">{c.index + 1}</th>
                    <td>{describeCall(c)}</td>
                    <td>{c.program === null ? "—" : `#${c.program}`}</td>
                    <td>{textureList(c.textures)}</td>
                    <td>{c.kind === "draw" ? c.blend : "—"}</td>
                    <td>{c.reasons.join("; ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
