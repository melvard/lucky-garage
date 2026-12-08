/** Inspector styles, scoped under `.lgi-root`; reuses the studio's base styles. */
export const INSPECTOR_CSS = `
.lgi-root{padding:12px;font-size:13px}
.lgi-header h1{font-size:18px;margin:0}
.lgi-tabs{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0;border-bottom:2px solid var(--ink);padding-bottom:8px}
.lgi-panel h2{font-size:16px;margin:4px 0 6px}
.lgi-panel h3{font-size:14px;margin:12px 0 4px}
.lgi-src{display:inline-block;font-size:11px;border-radius:9px;padding:0 6px;border:1px solid var(--line);color:var(--ink);background:#fff;min-width:5.5em;text-align:center}
.lgi-src-client{border-color:#257de0}
.lgi-src-transport{border-color:#7a6a50}
.lgi-src-service{border-color:#00b894}
.lgi-timeline{list-style:none;padding:0;margin:0;max-height:62vh;overflow:auto;border:1px solid var(--line);border-radius:6px;background:#fff}
.lgi-timeline li{border-bottom:1px solid #f0e8d8}
.lgi-root .lgi-row{display:flex;gap:8px;align-items:baseline;width:100%;text-align:left;border:0;border-radius:0;background:none;padding:3px 6px;min-height:0;font-size:12px}
.lgi-row time,.lgi-mini time{font:11px ui-monospace,Menlo,monospace;color:var(--muted);white-space:nowrap}
.lgi-summary{word-break:break-word}
.lgi-warn{background:#fff6e0}
.lgi-error{background:#fde8e5}
.lgi-json{font:11px/1.35 ui-monospace,Menlo,monospace;background:#f7f1e3;border-radius:4px;padding:6px;margin:2px 6px 6px;max-height:20em;overflow:auto;white-space:pre-wrap;word-break:break-all}
.lgi-requests tbody tr{cursor:pointer}
.lgi-selected{background:#fde9b8}
.lgi-status-timeout,.lgi-status-error{color:var(--err);font-weight:600}
.lgi-status-pending{color:var(--warn)}
.lgi-detail{margin-top:10px;border-top:1px solid var(--line);padding-top:6px}
.lgi-chips{list-style:none;display:flex;flex-wrap:wrap;gap:4px;padding:0;margin:4px 0}
.lgi-chips li{font-size:11px;border:1px solid var(--line);border-radius:4px;padding:1px 6px;background:#fff;color:var(--muted)}
.lgi-chips li.lgi-current{background:var(--ink);border-color:var(--ink);color:#fff;font-weight:700}
.lgi-mini{margin:4px 0;padding-left:1.2em;font-size:12px}
.lgi-verdict{border-left:4px solid;padding:4px 8px;margin:6px 0;background:#fff}
.lgi-verdict ul{margin:4px 0;padding-left:1em}
.lgi-ok{border-color:var(--ok)} .lgi-bad{border-color:var(--err)}
.lgi-scenarios{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px}
.lgi-scenario{border:1px solid var(--line);border-radius:6px;padding:8px;background:#fff}
.lgi-scenario p{margin:3px 0}
.lgi-scenario small{color:var(--muted)}
.lgi-scenario-head{display:flex;gap:8px;align-items:center}
.lgi-scenario-head button{margin-left:auto}
.lgi-stepper{margin:10px 0;display:flex;flex-direction:column;gap:6px}
.lgi-frame{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px}
.lgi-step-controls{display:flex;gap:6px;align-items:center}
.lgi-step-controls input{flex:1;min-width:0}
.lgi-step-label{margin:0;font-variant-numeric:tabular-nums}
.lgi-calls{max-height:40vh;overflow:auto;border:1px solid var(--line);border-radius:6px;background:#fff}
.lgi-calls tbody tr{cursor:pointer}
.lgi-calls td,.lgi-calls th{text-align:left}
`;
