import { useId, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

/**
 * Small in-house SVG charts (no chart library). Conventions (docs/MATHEMATICAL_LABORATORY.md):
 * categorical colours in a fixed order, bars ≤ 24 px thick with a 4 px rounded
 * data end, 2 px lines, a 2 px surface gap between stacked segments, hairline
 * grid, one value axis, a hover tooltip on every mark and a table view of the
 * same numbers. Text uses ink colours, never the series colour.
 */

/** Validated categorical slots (light surface), assigned in this order. */
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894"] as const;
export const INK = "#191919";
export const INK_2 = "#666666";
export const GRID = "#e4e4e4";

export interface Series {
  readonly name: string;
  readonly color: string;
}

/** About `count` round tick values covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step)
    ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** A bar with a 4 px rounded data end and a square baseline end. */
function barPath(x: number, y: number, w: number, h: number, end: "right" | "top"): string {
  if (w <= 0 || h <= 0) return "";
  if (end === "right") {
    const r = Math.min(4, w, h / 2);
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function Legend({ series }: { readonly series: readonly Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="lgl-legend">
      {series.map((s) => (
        <li key={s.name}>
          <span className="lgl-swatch" style={{ background: s.color }} aria-hidden="true" />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

export function Tooltip({
  x,
  y,
  children,
}: {
  readonly x: number;
  readonly y: number;
  readonly children: ReactNode;
}) {
  // x, y in percent of the chart box; flips to the left on the right half.
  return (
    <div
      className="lgl-tooltip"
      role="status"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        transform: `translate(${x > 60 ? "calc(-100% - 10px)" : "10px"}, -50%)`,
      }}
    >
      {children}
    </div>
  );
}

export function DataTable({
  caption,
  columns,
  rows,
}: {
  readonly caption: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly ReactNode[])[];
}) {
  return (
    <details className="lgl-table-view">
      <summary>Table view</summary>
      <table className="lgs-table lgs-compact">
        <caption className="lgl-sr">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={c} scope="col" style={i === 0 ? { textAlign: "left" } : undefined}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export interface HBarRow {
  readonly label: string;
  /** One value per series (stacked left to right). */
  readonly values: readonly number[];
  /** Extra tooltip lines. */
  readonly detail?: readonly string[];
}

/** Horizontal (optionally stacked) bar chart with the total labelled at the bar end. */
export function HBarChart({
  title,
  series,
  rows,
  format,
}: {
  readonly title: string;
  readonly series: readonly Series[];
  readonly rows: readonly HBarRow[];
  readonly format: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const ROW = 28;
  const BAR = 18;
  const LEFT = 132;
  const RIGHT = 84;
  const TOP = 6;
  const H = TOP + rows.length * ROW + 22;
  const total = (r: HBarRow) => r.values.reduce((a, b) => a + b, 0);
  const max = Math.max(1e-12, ...rows.map(total));
  const ticks = niceTicks(0, max, 4);
  const top = Math.max(max, ticks[ticks.length - 1] ?? max);
  const sx = (v: number) => (v / top) * (W - LEFT - RIGHT);
  const titleId = useId();
  const hovered = hover === null ? undefined : rows[hover];
  return (
    <figure className="lgl-chart">
      <figcaption id={titleId}>{title}</figcaption>
      <Legend series={series} />
      <div className="lgl-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={titleId}
          onMouseLeave={() => {
            setHover(null);
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={LEFT + sx(t)}
                x2={LEFT + sx(t)}
                y1={TOP}
                y2={H - 20}
                stroke={GRID}
                strokeWidth={1}
              />
              <text x={LEFT + sx(t)} y={H - 6} fill={INK_2} fontSize={11} textAnchor="middle">
                {format(t)}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            const y = TOP + i * ROW + (ROW - BAR) / 2;
            let x = LEFT;
            const last = r.values.reduce((k, v, j) => (v > 0 ? j : k), -1);
            return (
              <g key={r.label}>
                {hover === i && (
                  <rect x={0} y={TOP + i * ROW} width={W} height={ROW} fill="#f3f0ea" />
                )}
                <text x={LEFT - 8} y={y + BAR / 2 + 4} fill={INK} fontSize={12} textAnchor="end">
                  {r.label}
                </text>
                {r.values.map((v, j) => {
                  const w = sx(v);
                  const gap = j < last && w > 2 ? 2 : 0;
                  const d =
                    j === last
                      ? barPath(x, y, w, BAR, "right")
                      : w > 0
                        ? `M${x},${y}h${w - gap}v${BAR}h${-(w - gap)}Z`
                        : "";
                  x += w;
                  const color = series[j]?.color ?? SERIES_COLORS[0];
                  return d === "" ? null : <path key={j} d={d} fill={color} />;
                })}
                <text x={x + 6} y={y + BAR / 2 + 4} fill={INK_2} fontSize={11}>
                  {format(total(r))}
                </text>
                <rect
                  x={0}
                  y={TOP + i * ROW}
                  width={W}
                  height={ROW}
                  fill="transparent"
                  onMouseEnter={() => {
                    setHover(i);
                  }}
                >
                  <title>{`${r.label}: ${format(total(r))}`}</title>
                </rect>
              </g>
            );
          })}
        </svg>
        {hovered !== undefined && hover !== null && (
          <Tooltip
            x={((LEFT + sx(total(hovered))) / W) * 100}
            y={((TOP + hover * ROW + ROW / 2) / H) * 100}
          >
            <strong>{hovered.label}</strong>
            {series.length > 1 &&
              series.map((s, j) => (
                <div key={s.name}>
                  <span className="lgl-swatch" style={{ background: s.color }} aria-hidden="true" />
                  {s.name}: {format(hovered.values[j] ?? 0)}
                </div>
              ))}
            <div>Total: {format(total(hovered))}</div>
            {hovered.detail?.map((d) => (
              <div key={d}>{d}</div>
            ))}
          </Tooltip>
        )}
      </div>
      <DataTable
        caption={title}
        columns={["", ...(series.length > 1 ? series.map((s) => s.name) : []), "Total"]}
        rows={rows.map((r) => [
          r.label,
          ...(series.length > 1 ? r.values.map(format) : []),
          format(total(r)),
        ])}
      />
    </figure>
  );
}

export interface ColumnDatum {
  readonly label: string;
  readonly value: number;
}

/** Vertical bars over ordered categories (a distribution). */
export function ColumnChart({
  title,
  data,
  format,
  xLabel,
}: {
  readonly title: string;
  readonly data: readonly ColumnDatum[];
  readonly format: (v: number) => string;
  readonly xLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const LEFT = 52;
  const RIGHT = 8;
  const TOP = 10;
  const BOTTOM = 40;
  const max = Math.max(1e-12, ...data.map((d) => d.value));
  const ticks = niceTicks(0, max, 4);
  const top = Math.max(max, ticks[ticks.length - 1] ?? max);
  const band = (W - LEFT - RIGHT) / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(24, band - 2));
  const sy = (v: number) => (v / top) * (H - TOP - BOTTOM);
  const labelEvery = Math.ceil(data.length / 16);
  const titleId = useId();
  const hovered = hover === null ? undefined : data[hover];
  return (
    <figure className="lgl-chart">
      <figcaption id={titleId}>{title}</figcaption>
      <div className="lgl-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={titleId}
          onMouseLeave={() => {
            setHover(null);
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={LEFT}
                x2={W - RIGHT}
                y1={H - BOTTOM - sy(t)}
                y2={H - BOTTOM - sy(t)}
                stroke={GRID}
              />
              <text
                x={LEFT - 6}
                y={H - BOTTOM - sy(t) + 4}
                fill={INK_2}
                fontSize={11}
                textAnchor="end"
              >
                {format(t)}
              </text>
            </g>
          ))}
          <line x1={LEFT} x2={W - RIGHT} y1={H - BOTTOM} y2={H - BOTTOM} stroke={INK_2} />
          {data.map((d, i) => {
            const cx = LEFT + band * (i + 0.5);
            const h = sy(d.value);
            return (
              <g key={d.label}>
                {hover === i && (
                  <rect
                    x={cx - band / 2}
                    y={TOP}
                    width={band}
                    height={H - TOP - BOTTOM}
                    fill="#f3f0ea"
                  />
                )}
                <path
                  d={barPath(cx - barW / 2, H - BOTTOM - h, barW, h, "top")}
                  fill={SERIES_COLORS[0]}
                />
                {i % labelEvery === 0 && (
                  <text x={cx} y={H - BOTTOM + 14} fill={INK_2} fontSize={11} textAnchor="middle">
                    {d.label}
                  </text>
                )}
                <rect
                  x={cx - Math.max(band, 24) / 2}
                  y={TOP}
                  width={Math.max(band, 24)}
                  height={H - TOP - BOTTOM}
                  fill="transparent"
                  onMouseEnter={() => {
                    setHover(i);
                  }}
                >
                  <title>{`${d.label}: ${format(d.value)}`}</title>
                </rect>
              </g>
            );
          })}
          <text
            x={LEFT + (W - LEFT - RIGHT) / 2}
            y={H - 6}
            fill={INK_2}
            fontSize={11}
            textAnchor="middle"
          >
            {xLabel}
          </text>
        </svg>
        {hovered !== undefined && hover !== null && (
          <Tooltip
            x={((LEFT + band * (hover + 0.5)) / W) * 100}
            y={((H - BOTTOM - sy(hovered.value)) / H) * 100}
          >
            <strong>
              {xLabel} {hovered.label}
            </strong>
            <div>{format(hovered.value)}</div>
          </Tooltip>
        )}
      </div>
      <DataTable
        caption={title}
        columns={[xLabel, "Value"]}
        rows={data.map((d) => [d.label, format(d.value)])}
      />
    </figure>
  );
}

export interface ConvergenceDatum {
  readonly rounds: number;
  readonly rtp: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Monte Carlo estimate after each merged stream (log rounds axis), its 95%
 * interval as a band, and the exact value as a dashed reference line.
 */
export function ConvergenceChart({
  title,
  points,
  exact,
  format,
}: {
  readonly title: string;
  readonly points: readonly ConvergenceDatum[];
  readonly exact: number | null;
  readonly format: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 260;
  const LEFT = 64;
  const RIGHT = 56;
  const TOP = 12;
  const BOTTOM = 36;
  const titleId = useId();
  const first = points[0];
  const lastPoint = points[points.length - 1];
  if (first === undefined || lastPoint === undefined)
    return (
      <figure className="lgl-chart">
        <figcaption id={titleId}>{title}</figcaption>
        <p className="lgs-note">No Monte Carlo points yet.</p>
      </figure>
    );
  const x0 = Math.log10(first.rounds);
  const x1 = Math.max(x0 + 1e-6, Math.log10(lastPoint.rounds));
  // Scale y to the later points so the wide early intervals do not flatten the curve.
  const tail = points.slice(Math.min(points.length - 1, 2));
  let y0 = Math.min(...tail.map((p) => p.lo), exact ?? Infinity);
  let y1 = Math.max(...tail.map((p) => p.hi), exact ?? -Infinity);
  const pad = (y1 - y0) * 0.15 || 0.01;
  y0 -= pad;
  y1 += pad;
  const sx = (r: number) => LEFT + ((Math.log10(r) - x0) / (x1 - x0)) * (W - LEFT - RIGHT);
  const sy = (v: number) =>
    TOP + (1 - (Math.min(y1, Math.max(y0, v)) - y0) / (y1 - y0)) * (H - TOP - BOTTOM);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.rounds)},${sy(p.rtp)}`).join("");
  const bandPath =
    points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.rounds)},${sy(p.hi)}`).join("") +
    [...points]
      .reverse()
      .map((p) => `L${sx(p.rounds)},${sy(p.lo)}`)
      .join("") +
    "Z";
  const yTicks = niceTicks(y0, y1, 5);
  const xTicks: number[] = [];
  for (let e = Math.ceil(x0); e <= Math.floor(x1); e += 1) xTicks.push(e);
  const onMove = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(sx(p.rounds) - x) < Math.abs(sx(points[best]?.rounds ?? 1) - x)) best = i;
    });
    setHover(best);
  };
  const hp = hover === null ? undefined : points[hover];
  return (
    <figure className="lgl-chart">
      <figcaption id={titleId}>{title}</figcaption>
      <ul className="lgl-legend">
        <li>
          <span
            className="lgl-swatch"
            style={{ background: SERIES_COLORS[0] }}
            aria-hidden="true"
          />
          Estimate with 95% interval
        </li>
        {exact !== null && (
          <li>
            <span className="lgl-swatch lgl-dash" aria-hidden="true" />
            Exact RTP
          </li>
        )}
      </ul>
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
                {format(t)}
              </text>
            </g>
          ))}
          {xTicks.map((e) => (
            <text
              key={e}
              x={sx(10 ** e)}
              y={H - BOTTOM + 16}
              fill={INK_2}
              fontSize={11}
              textAnchor="middle"
            >
              10{superscript(e)}
            </text>
          ))}
          <text
            x={LEFT + (W - LEFT - RIGHT) / 2}
            y={H - 4}
            fill={INK_2}
            fontSize={11}
            textAnchor="middle"
          >
            rounds simulated (log scale)
          </text>
          <path d={bandPath} fill={SERIES_COLORS[0]} fillOpacity={0.12} />
          {exact !== null && (
            <g>
              <line
                x1={LEFT}
                x2={W - RIGHT}
                y1={sy(exact)}
                y2={sy(exact)}
                stroke={INK}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <text x={W - RIGHT + 4} y={sy(exact) + 4} fill={INK} fontSize={11}>
                exact
              </text>
            </g>
          )}
          <path
            d={line}
            fill="none"
            stroke={SERIES_COLORS[0]}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <circle
            cx={sx(lastPoint.rounds)}
            cy={sy(lastPoint.rtp)}
            r={4}
            fill={SERIES_COLORS[0]}
            stroke="#fff"
            strokeWidth={2}
          />
          {hp !== undefined && (
            <g>
              <line
                x1={sx(hp.rounds)}
                x2={sx(hp.rounds)}
                y1={TOP}
                y2={H - BOTTOM}
                stroke={INK_2}
                strokeWidth={1}
              />
              <circle
                cx={sx(hp.rounds)}
                cy={sy(hp.rtp)}
                r={4}
                fill={SERIES_COLORS[0]}
                stroke="#fff"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
        {hp !== undefined && (
          <Tooltip x={(sx(hp.rounds) / W) * 100} y={(sy(hp.rtp) / H) * 100}>
            <strong>{hp.rounds.toLocaleString("en-US")} rounds</strong>
            <div>Estimate: {format(hp.rtp)}</div>
            <div>
              95% interval: {format(hp.lo)} – {format(hp.hi)}
            </div>
            {exact !== null && <div>Exact: {format(exact)}</div>}
          </Tooltip>
        )}
      </div>
      <DataTable
        caption={title}
        columns={["Rounds", "Estimate", "95% low", "95% high"]}
        rows={points.map((p) => [
          p.rounds.toLocaleString("en-US"),
          format(p.rtp),
          format(p.lo),
          format(p.hi),
        ])}
      />
    </figure>
  );
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export const superscript = (n: number): string =>
  String(n)
    .split("")
    .map((c) => (c === "-" ? "⁻" : (SUPERSCRIPT[Number(c)] ?? c)))
    .join("");
