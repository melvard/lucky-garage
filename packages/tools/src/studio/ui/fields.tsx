import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import type { ValidationIssue } from "@lucky-garage/domain";
import { issuesAt, paramById } from "../params.js";
import type { Range } from "../params.js";

/** Issues shown next to a field or list. */
export function IssueList({ issues }: { readonly issues: readonly ValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="lgs-issues">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${String(i)}`} className={`lgs-issue lgs-${issue.severity}`}>
          <span className="lgs-issue-tag">{issue.severity === "error" ? "Error" : "Warning"}</span>{" "}
          {issue.message} <code>{issue.code}</code>
        </li>
      ))}
    </ul>
  );
}

/**
 * Labelled field with the parameter's metadata: range, unit, explanation,
 * dependencies and the validation issues located at its path.
 */
export function Field(props: {
  readonly param: string;
  readonly issues: readonly ValidationIssue[];
  readonly path?: readonly (string | number)[];
  readonly label?: string;
  readonly children: (id: string) => ReactNode;
}) {
  const id = useId();
  const meta = paramById(props.param);
  const path = props.path ?? meta?.path ?? [];
  const here = issuesAt(props.issues, path);
  return (
    <div className={`lgs-field${here.some((i) => i.severity === "error") ? " lgs-invalid" : ""}`}>
      <label htmlFor={id} className="lgs-label">
        {props.label ?? meta?.label ?? props.param}
        {meta?.range !== undefined && meta.type === "integer" ? (
          <span className="lgs-range">
            {" "}
            {meta.range.min}–{meta.range.max}
            {meta.unit !== undefined ? ` ${meta.unit}` : ""}
          </span>
        ) : null}
      </label>
      {props.children(id)}
      {meta !== undefined ? <ParamHelp param={meta.id} /> : null}
      <IssueList issues={here} />
    </div>
  );
}

/** Explanation and dependencies of a parameter, collapsed by default. */
export function ParamHelp({ param }: { readonly param: string }) {
  const meta = paramById(param);
  if (meta === undefined) return null;
  return (
    <details className="lgs-help">
      <summary>About this parameter</summary>
      <p>{meta.explanation}</p>
      {meta.range !== undefined ? (
        <p>
          Allowed: {meta.range.min}–{meta.range.max}
          {meta.unit !== undefined ? ` ${meta.unit}` : ""}
          {meta.type === "symbol-list" || meta.type === "row-pattern" ? " (count)" : ""}.
        </p>
      ) : null}
      {meta.dependsOn.length > 0 ? (
        <p>Interacts with: {meta.dependsOn.map((d) => paramById(d)?.label ?? d).join(", ")}.</p>
      ) : null}
    </details>
  );
}

/**
 * Integer input that keeps what is typed until it is committed (blur or
 * Enter), then clamps it into the range. Empty input commits `null` when
 * `allowEmpty` (e.g. "no pay").
 */
export function NumberInput(props: {
  readonly id?: string;
  readonly value: number | undefined;
  readonly range: Range;
  readonly allowEmpty?: boolean;
  readonly label?: string;
  readonly onCommit: (value: number | null) => void;
}) {
  const shown = props.value === undefined ? "" : String(props.value);
  const [text, setText] = useState(shown);
  useEffect(() => {
    setText(shown);
  }, [shown]);
  const commit = (): void => {
    const trimmed = text.trim();
    if (trimmed === "") {
      if (props.allowEmpty === true) props.onCommit(null);
      else setText(shown);
      return;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      setText(shown);
      return;
    }
    const clamped = Math.min(props.range.max, Math.max(props.range.min, Math.round(n)));
    setText(String(clamped));
    if (clamped !== props.value) props.onCommit(clamped);
  };
  return (
    <input
      id={props.id}
      className="lgs-number"
      type="number"
      inputMode="numeric"
      min={props.range.min}
      max={props.range.max}
      step={1}
      value={text}
      aria-label={props.label}
      placeholder={props.allowEmpty === true ? "—" : undefined}
      onChange={(e) => {
        setText(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}

/** Text input committed on blur or Enter. */
export function TextInput(props: {
  readonly id?: string;
  readonly value: string;
  readonly maxLength: number;
  readonly multiline?: boolean;
  readonly label?: string;
  readonly onCommit: (value: string) => void;
}) {
  const [text, setText] = useState(props.value);
  useEffect(() => {
    setText(props.value);
  }, [props.value]);
  const commit = (): void => {
    if (text !== props.value) props.onCommit(text);
  };
  return props.multiline === true ? (
    <textarea
      id={props.id}
      className="lgs-text"
      rows={3}
      maxLength={props.maxLength}
      value={text}
      aria-label={props.label}
      onChange={(e) => {
        setText(e.target.value);
      }}
      onBlur={commit}
    />
  ) : (
    <input
      id={props.id}
      className="lgs-text"
      type="text"
      maxLength={props.maxLength}
      value={text}
      aria-label={props.label}
      onChange={(e) => {
        setText(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}
