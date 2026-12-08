/**
 * Studio styles, scoped under `.lgs-root` (lucky-garage studio) and inserted
 * next to the mounted root, so nothing leaks into a host page. Local system
 * fonts only (no remote fonts).
 */
export const STUDIO_CSS = `
.lgs-root{--ink:#1d1a16;--paper:#fbf4e4;--panel:#fffaf0;--line:#d8cbb0;--accent:#c8402e;--ok:#2f7d4a;--warn:#a86a00;--err:#b3261e;--muted:#6b5f4d;
  font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--paper);min-height:100%;box-sizing:border-box;padding:16px}
.lgs-root *,.lgs-root *::before,.lgs-root *::after{box-sizing:inherit}
.lgs-root h1{font-size:22px;margin:0}
.lgs-root h2{font-size:18px;margin:0 0 8px}
.lgs-root h3{font-size:15px;margin:16px 0 6px}
.lgs-root h4{font-size:14px;margin:10px 0 4px}
.lgs-root small{color:var(--muted);font-weight:normal}
.lgs-root code{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;background:#f1e6cf;padding:1px 4px;border-radius:3px}
.lgs-root button{font:inherit;color:inherit;background:#fff;border:1.5px solid var(--ink);border-radius:6px;padding:5px 10px;cursor:pointer;min-height:32px}
.lgs-root button:hover:not(:disabled){background:#f6ecd8}
.lgs-root button:disabled{opacity:.45;cursor:not-allowed}
.lgs-root button:focus-visible,.lgs-root input:focus-visible,.lgs-root select:focus-visible,.lgs-root textarea:focus-visible{outline:3px solid #2b6cb0;outline-offset:2px}
.lgs-root .lgs-primary{background:var(--accent);color:#fff;border-color:#7a2318}
.lgs-root .lgs-primary:hover:not(:disabled){background:#a83322}
.lgs-root input,.lgs-root select,.lgs-root textarea{font:inherit;border:1.5px solid var(--line);border-radius:5px;padding:4px 6px;background:#fff;color:var(--ink)}
.lgs-number{width:7em}
.lgs-text{width:100%;max-width:36em}
.lgs-header{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;justify-content:space-between;border-bottom:2px solid var(--ink);padding-bottom:10px}
.lgs-status{margin:4px 0 0;color:var(--muted)}
.lgs-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}
.lgs-gate{display:inline-flex;flex-direction:column;max-width:15em}
.lgs-gate small{font-size:12px}
.lgs-message{min-height:1.5em;margin:8px 0}
.lgs-message.lgs-success{color:var(--ok)} .lgs-message.lgs-error{color:var(--err)}
.lgs-message.lgs-warning{border-left:4px solid var(--warn);padding:6px 10px;background:color-mix(in srgb,var(--warn) 12%,transparent)}
.lgs-body{display:grid;grid-template-columns:11em minmax(0,1fr) 19em;gap:16px;align-items:start}
@media (max-width:1100px){.lgs-body{grid-template-columns:1fr}.lgs-nav{flex-direction:row!important;flex-wrap:wrap}}
.lgs-nav{display:flex;flex-direction:column;gap:4px;position:sticky;top:8px}
.lgs-nav-item{text-align:left;display:flex;justify-content:space-between;gap:6px;border-color:var(--line)!important}
.lgs-nav-item[aria-current=page]{background:var(--ink)!important;color:#fff!important}
.lgs-count{background:var(--err);color:#fff;border-radius:9px;padding:0 7px;font-size:12px}
.lgs-panel,.lgs-side-panel{background:var(--panel);border:1.5px solid var(--line);border-radius:8px;padding:14px}
.lgs-side{display:flex;flex-direction:column;gap:12px;position:sticky;top:8px}
.lgs-field{margin:0 0 14px}
.lgs-label{display:block;font-weight:600;margin-bottom:3px}
.lgs-range{color:var(--muted);font-weight:normal;font-size:12px}
.lgs-invalid input,.lgs-invalid select{border-color:var(--err)}
.lgs-help{margin:4px 0;color:var(--muted)}
.lgs-help summary{cursor:pointer;font-size:12px}
.lgs-help p{margin:4px 0}
.lgs-issues{list-style:none;padding:0;margin:6px 0}
.lgs-issue{padding:4px 8px;border-left:4px solid;margin:3px 0;background:#fff}
.lgs-issue.lgs-error{border-color:var(--err)} .lgs-issue.lgs-warning{border-color:var(--warn)}
.lgs-issue-tag{font-weight:700;font-size:12px}
.lgs-error-text{color:var(--err)}
.lgs-table{border-collapse:collapse;width:100%}
.lgs-table th,.lgs-table td{border-bottom:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}
.lgs-table thead th{font-size:12px;color:var(--muted)}
.lgs-compact td,.lgs-compact th{padding:2px 6px;text-align:right}
.lgs-compact th[scope=row]{text-align:left}
.lgs-toolbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 8px}
.lgs-tab[aria-pressed=true]{background:var(--ink)!important;color:#fff}
.lgs-sep{width:12px}
.lgs-columns{display:grid;grid-template-columns:minmax(16em,1fr) minmax(16em,1fr);gap:16px}
@media (max-width:800px){.lgs-columns{grid-template-columns:1fr}}
.lgs-strip{list-style:none;padding:0;margin:0;max-height:60vh;overflow:auto;border:1px solid var(--line);border-radius:6px}
.lgs-strip li{display:flex;gap:6px;align-items:center;padding:2px 6px;border-bottom:1px solid #efe4cc}
.lgs-strip li.lgs-in-window{background:#fde9b8}
.lgs-pos{width:2.5em;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}
.lgs-icon{min-width:32px;padding:2px 6px!important}
.lgs-window{list-style:none;padding:0;margin:6px 0;border:2px solid var(--ink);border-radius:6px;max-width:14em}
.lgs-window li{padding:6px 10px;border-bottom:1px solid var(--line)}
.lgs-window li:last-child{border-bottom:0}
.lgs-note{color:var(--muted);margin:4px 0}
.lgs-advice{color:var(--warn)}
.lgs-inline{display:inline-flex;align-items:center;gap:4px;margin-right:10px}
.lgs-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.lgs-lines{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(13em,1fr));gap:10px}
.lgs-line{border:1px solid var(--line);border-radius:6px;padding:8px;background:#fff}
.lgs-line-head{display:flex;gap:6px;align-items:center;justify-content:space-between;margin-bottom:6px}
.lgs-grid{display:inline-flex;flex-direction:column;gap:3px}
.lgs-grid-row{display:flex;gap:3px}
.lgs-root .lgs-cell{width:32px;height:32px;min-height:32px;padding:0;border:1.5px solid var(--line);background:#fff;border-radius:4px}
.lgs-root .lgs-cell.lgs-on{background:var(--accent);border-color:#7a2318}
.lgs-chip{display:inline-flex;gap:2px;align-items:center}
.lgs-badge{display:inline-block;font-size:11px;border:1px solid var(--ink);border-radius:9px;padding:0 7px}
.lgs-badge.lgs-active{background:var(--ok);border-color:var(--ok);color:#fff}
.lgs-badge.lgs-warn{border-color:var(--warn);color:var(--warn)}
.lgs-stats{display:grid;grid-template-columns:auto auto;gap:2px 12px;margin:0}
.lgs-stats dt{color:var(--muted)} .lgs-stats dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.lgs-wrap{word-break:break-all}
.lgs-link{border:0!important;background:none!important;padding:0!important;min-height:0!important;text-decoration:underline;color:#2b5797!important}
.lgs-json{width:100%;font:12px ui-monospace,Menlo,monospace}
.lgs-diff ul{list-style:none;padding:0;margin:0}
.lgs-diff li{padding:2px 0}
.lgs-diff ins{background:#d9f2df;text-decoration:none} .lgs-diff del{background:#f8d7d3}
.lgs-diff-mark{font-family:ui-monospace,monospace;font-weight:700}
`;
