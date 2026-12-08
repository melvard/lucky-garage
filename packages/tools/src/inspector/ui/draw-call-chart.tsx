import { useId, useState } from "react";
import type { MouseEvent } from "react";
import { DataTable, GRID, INK_2, SERIES_COLORS, Tooltip, niceTicks } from "../../lab/ui/charts.js";

/** Frames per draw-call count, most frequent first: the chart's table view. */
export function drawCallHistogram(
  history: readonly number[],
): { readonly calls: number; readonly frames: number }[] {
  const counts = new Map<number, number>();
  for (const calls of history) counts.set(calls, (counts.get(calls) ?? 0) + 1);
  return [...counts]
    .map(([calls, frames]) => ({ calls, frames }))
    .sort((a, b) => b.frames - a.frames || a.calls - b.calls);
}

/**
 * Draw calls per frame over the measured window (ADR-0061): one series, a
 * 2 px line, hairline grid, a crosshair tooltip and a table view, following
 * the laboratory's chart conventions (ADR-0050).
 */
export function DrawCallChart({ history }: { readonly history: readonly number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const title = `Draw calls per frame, last ${history.length.toLocaleString("en-US")} frames`;
  if (history.length === 0) return null;
  const W = 640;
  const H = 280;
  const LEFT = 40;
  const RIGHT = 12;
  const TOP = 10;
  const BOTTOM = 34;
  const n = history.length;
  const peak = history.reduce((a, b) => Math.max(a, b), 0);
  const yTicks = niceTicks(0, Math.max(peak, 1), 4);
  const yMax = Math.max(yTicks.at(-1) ?? 1, peak, 1);
  // x: frames ago, oldest at the left, the newest frame at the right edge.
  const sx = (i: number) => LEFT + (n === 1 ? 1 : i / (n - 1)) * (W - LEFT - RIGHT);
  const sy = (v: number) => TOP + (1 - v / yMax) * (H - TOP - BOTTOM);
  const line = history.map((v, i) => `${i === 0 ? "M" : "L"}${sx(i)},${sy(v)}`).join("");
  // Ticks in frames ago, so the newest frame is labelled "now".
  const xTicks = niceTicks(0, n - 1, 4)
    .filter((ago) => ago <= n - 1)
    .map((ago) => n - 1 - ago);
  const onMove = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * W;
    const i = Math.round(((x - LEFT) / (W - LEFT - RIGHT)) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hv = hover === null ? undefined : history[hover];
  return (
    <figure className="lgl-chart">
      <figcaption id={titleId}>{title}</figcaption>
      <div className="lgl-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={titleId}
          onMouseMove={onMove}
          onMouseLeave={() => {
            setHover(null);
          }}
        >
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={W - RIGHT} y1={sy(t)} y2={sy(t)} stroke={GRID} />
              <text x={LEFT - 6} y={sy(t) + 4} fill={INK_2} fontSize={11} textAnchor="end">
                {t}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text
              key={t}
              x={sx(t)}
              y={H - BOTTOM + 16}
              fill={INK_2}
              fontSize={11}
              textAnchor="middle"
            >
              {t === n - 1 ? "now" : `−${n - 1 - t}`}
            </text>
          ))}
          <text
            x={LEFT + (W - LEFT - RIGHT) / 2}
            y={H - 4}
            fill={INK_2}
            fontSize={11}
            textAnchor="middle"
          >
            frames ago
          </text>
          <path
            d={line}
            fill="none"
            stroke={SERIES_COLORS[0]}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {hover !== null && hv !== undefined && (
            <g>
              <line
                x1={sx(hover)}
                x2={sx(hover)}
                y1={TOP}
                y2={H - BOTTOM}
                stroke={INK_2}
                strokeWidth={1}
              />
              <circle
                cx={sx(hover)}
                cy={sy(hv)}
                r={4}
                fill={SERIES_COLORS[0]}
                stroke="#fff"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
        {hover !== null && hv !== undefined && (
          <Tooltip x={(sx(hover) / W) * 100} y={(sy(hv) / H) * 100}>
            <strong>{hover === n - 1 ? "Latest frame" : `${n - 1 - hover} frames ago`}</strong>
            <div>
              {hv} draw call{hv === 1 ? "" : "s"}
            </div>
          </Tooltip>
        )}
      </div>
      <DataTable
        caption={`${title}: frames per draw-call count`}
        columns={["Draw calls", "Frames"]}
        rows={drawCallHistogram(history).map((r) => [r.calls, r.frames])}
      />
    </figure>
  );
}
