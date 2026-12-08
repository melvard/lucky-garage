/** Chart styles shared by the laboratory and the inspector (ADR-0050). */
export const CHART_CSS = `
.lgl-chart{margin:12px 0;background:#ffffff;border:1px solid var(--line);border-radius:8px;padding:10px 12px}
.lgl-chart figcaption{font-weight:600;margin:0 0 4px;color:#191919}
.lgl-plot{position:relative}
.lgl-plot svg{display:block;width:100%;height:auto;overflow:visible}
.lgl-legend{list-style:none;display:flex;flex-wrap:wrap;gap:4px 14px;padding:0;margin:0 0 6px;font-size:12px;color:#666666}
.lgl-legend li{display:inline-flex;align-items:center;gap:6px}
.lgl-swatch{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.lgl-dash{width:16px;height:0;border-top:2px dashed #191919;border-radius:0}
.lgl-tooltip{position:absolute;pointer-events:none;background:#ffffff;color:#191919;border:1px solid #cfcfcf;border-radius:6px;padding:6px 8px;font-size:12px;line-height:1.4;box-shadow:0 2px 8px rgba(0,0,0,.12);white-space:nowrap;z-index:2}
.lgl-table-view{margin-top:6px}
.lgl-table-view summary{cursor:pointer;font-size:12px;color:#666666}
.lgl-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;

/**
 * Laboratory styles, scoped under `.lgl-root` and added next to the studio
 * styles (the laboratory reuses the studio's panels, buttons and tables).
 */
export const LAB_CSS = `
.lgl-root .lgs-panel{margin:0 0 16px}
.lgl-body{display:grid;grid-template-columns:11em minmax(0,1fr);gap:16px;align-items:start}
@media (max-width:900px){.lgl-body{grid-template-columns:1fr}.lgl-root .lgs-nav{flex-direction:row!important;flex-wrap:wrap;position:static}}
.lgl-version{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.lgl-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(10.5em,1fr));gap:10px;margin:10px 0}
.lgl-tile{background:#fff;border:1.5px solid var(--line);border-radius:8px;padding:8px 10px}
.lgl-tile-label{font-size:12px;color:#666666}
.lgl-tile-value{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;color:#191919}
.lgl-tile-note{font-size:12px;color:#666666}
.lgl-progress{display:inline-flex;gap:6px;align-items:center;font-variant-numeric:tabular-nums}
.lgl-progress progress{width:12em}
${CHART_CSS}.lgl-window{border-collapse:separate;border-spacing:4px;margin:10px 0}
.lgl-window td{border:2px solid var(--ink);border-radius:6px;background:#fff;width:7.5em;height:3em;text-align:center;font-size:13px}
.lgl-window td.lgl-win{background:#fde9b8}
.lgl-formulas dt{font-weight:700;margin-top:10px}
.lgl-formulas dd{margin:2px 0 0 0}
`;
