import { useState } from "react";
import type { ValidationIssue } from "@lucky-garage/domain";
import type { DiffEntry } from "../diff.js";
import type { StudioModel, StudioState } from "../model.js";
import { SECTIONS } from "../params.js";
import { IssueList } from "./fields.js";

interface Props {
  readonly model: StudioModel;
  readonly state: StudioState;
}

const short = (hash: string) => hash.slice(0, 10);

export function DiffView({ entries }: { readonly entries: readonly DiffEntry[] }) {
  if (entries.length === 0) return <p className="lgs-note">No differences.</p>;
  return (
    <div className="lgs-diff">
      {SECTIONS.map((section) => {
        const rows = entries.filter((e) => e.section === section.id);
        if (rows.length === 0) return null;
        return (
          <div key={section.id}>
            <h4>
              {section.label} <small>({rows.length})</small>
            </h4>
            <ul>
              {rows.map((e, i) => (
                <li key={i} className={`lgs-diff-${e.kind}`}>
                  <span className="lgs-diff-mark" aria-hidden="true">
                    {e.kind === "added" ? "+" : e.kind === "removed" ? "−" : "~"}
                  </span>{" "}
                  {e.where}:{" "}
                  {e.kind === "added" ? (
                    <ins>{e.after}</ins>
                  ) : e.kind === "removed" ? (
                    <del>{e.before}</del>
                  ) : (
                    <>
                      <del>{e.before}</del> → <ins>{e.after}</ins>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function VersionsPanel({ model, state }: Props) {
  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("draft");
  const [diff, setDiff] = useState<{ label: string; entries: DiffEntry[] } | null>(null);
  const label = (hash: string) => {
    const v = state.versions.find((x) => x.hash === hash);
    return v === undefined ? short(hash) : `${v.title} v${v.version} (${short(hash)})`;
  };
  const compare = async (a: string, b: string | null) => {
    const entries = await model.diff(a, b);
    setDiff({ label: `${label(a)} → ${b === null ? "draft" : label(b)}`, entries });
  };
  return (
    <section className="lgs-panel" aria-labelledby="lgs-versions">
      <h2 id="lgs-versions">Versions</h2>
      <p className="lgs-note">
        Saved versions are immutable and identified by the SHA-256 of their content. The service
        keeps the newest 20 studio versions plus the bundled default and the active one.
      </p>
      <div className="lgs-toolbar">
        <button type="button" onClick={() => void model.restoreDefault()}>
          Load bundled default into draft
        </button>
      </div>
      <table className="lgs-table">
        <thead>
          <tr>
            <th scope="col">Version</th>
            <th scope="col">Hash</th>
            <th scope="col">Saved</th>
            <th scope="col">Status</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {state.versions.map((v) => (
            <tr key={v.hash}>
              <th scope="row">
                {v.title} <small>v{v.version}</small>
              </th>
              <td>
                <code title={v.hash}>{short(v.hash)}</code>
              </td>
              <td>{v.source === "bundled" ? "bundled" : new Date(v.savedAt).toLocaleString()}</td>
              <td>
                {v.hash === state.activeHash ? (
                  <span className="lgs-badge lgs-active">active</span>
                ) : null}{" "}
                {v.hash === state.base?.summary.hash ? (
                  <span className="lgs-badge">draft base</span>
                ) : null}{" "}
                {v.warnings.length > 0 ? (
                  <span className="lgs-badge lgs-warn">{v.warnings.length} warning(s)</span>
                ) : null}
              </td>
              <td className="lgs-actions">
                <button type="button" onClick={() => void model.openVersion(v.hash)}>
                  Load into draft
                </button>
                <button type="button" onClick={() => void compare(v.hash, null)}>
                  Diff with draft
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Compare two versions</h3>
      <div className="lgs-row">
        <label className="lgs-inline">
          From{" "}
          <select
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
            }}
          >
            <option value="">choose…</option>
            {state.versions.map((v) => (
              <option key={v.hash} value={v.hash}>
                {label(v.hash)}
              </option>
            ))}
          </select>
        </label>
        <label className="lgs-inline">
          To{" "}
          <select
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
            }}
          >
            <option value="draft">current draft</option>
            {state.versions.map((v) => (
              <option key={v.hash} value={v.hash}>
                {label(v.hash)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={from === ""}
          onClick={() => void compare(from, to === "draft" ? null : to)}
        >
          Compare
        </button>
      </div>
      {diff !== null ? (
        <div aria-live="polite">
          <h3>{diff.label}</h3>
          <DiffView entries={diff.entries} />
        </div>
      ) : null}
    </section>
  );
}

export function ImportExportPanel({ model }: Props) {
  const [text, setText] = useState("");
  const [issues, setIssues] = useState<readonly ValidationIssue[] | null>(null);
  const download = () => {
    const blob = new Blob([model.exportText()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${model.state.draft.id}-v${String(model.state.draft.version)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const load = (value: string) => {
    setIssues(model.importText(value));
  };
  return (
    <section className="lgs-panel" aria-labelledby="lgs-io">
      <h2 id="lgs-io">Import and export</h2>
      <h3>Export the draft</h3>
      <div className="lgs-toolbar">
        <button type="button" onClick={download}>
          Download JSON
        </button>
        <button
          type="button"
          onClick={() => {
            setText(model.exportText());
          }}
        >
          Show JSON below
        </button>
      </div>
      <h3>Import into the draft</h3>
      <p className="lgs-note">
        A file with the configuration's structure replaces the draft (not the active version).
        Anything else is refused and the draft stays as it is.
      </p>
      <div className="lgs-toolbar">
        <label className="lgs-inline">
          File{" "}
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file !== undefined) void file.text().then(load);
              e.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          disabled={text.trim() === ""}
          onClick={() => {
            load(text);
          }}
        >
          Import text below
        </button>
      </div>
      <textarea
        className="lgs-json"
        aria-label="Configuration JSON"
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        rows={16}
      />
      {issues !== null && issues.length > 0 ? <IssueList issues={issues} /> : null}
    </section>
  );
}
