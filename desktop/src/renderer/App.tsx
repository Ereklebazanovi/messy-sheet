import { useEffect, useMemo, useReducer, useRef, useState, type DragEvent } from "react";
import type { Issue, ParseOptions } from "messy-sheet";
import { toAddress, toPlace, type Place } from "./address";
import { Changes } from "./Changes";
import { toCleanFile } from "./clean-file";
import { identity, rowsByKey } from "./compare";
import { FieldList } from "./FieldList";
import { loadFields, saveFields } from "./fields";
import { Grid } from "./Grid";
import { NO_CORRECTIONS, readFile, type Reading } from "./reading";
import { reduce } from "./state";
import { readTemplate } from "./template";
import { count } from "./text";
import { useComparison, type Source } from "./useComparison";

const FILE_PROBLEMS = {
  missing: "The file was moved, renamed or deleted. This is its last content.",
  unreadable: "The file cannot be read now. It may be open in a program that locks it.",
  too_large: "The file is larger than 100 MB.",
};

type Tab = "problems" | "columns" | "changes";

export function App() {
  const [state, dispatch] = useReducer(reduce, undefined, () => ({
    fields: loadFields(),
    file: null,
    corrections: NO_CORRECTIONS,
    options: {},
  }));
  const { fields, file, corrections, options } = state;
  const [reading, setReading] = useState<Reading | null>(null);
  const [mistake, setMistake] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Place | null>(null);
  const [tab, setTab] = useState<Tab>("problems");
  const [source, setSource] = useState<Source | null>(null);
  const [update, setUpdate] = useState("");
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => window.desktop.onUpdate((update) => dispatch({ type: "file", update })), []);
  useEffect(() => window.desktop.onUpdateReady(setUpdate), []);
  useEffect(() => saveFields(fields), [fields]);
  useEffect(() => {
    setSelected(null);
    setNotice("");
    setReading(null);
    setSource(null);
  }, [file?.id]);

  const bytes = file?.bytes;
  useEffect(() => {
    let current = true;
    if (bytes) {
      readFile(bytes, fields, corrections, options).then(
        (next) => {
          if (!current) return;
          setReading(next);
          setMistake("");
        },
        // A mistake in the list of fields. The last good reading stays on the screen.
        (error: unknown) => current && setMistake(error instanceof Error ? error.message : String(error)),
      );
    }
    return () => {
      current = false;
    };
  }, [bytes, fields, corrections, options]);

  const issues = reading?.result.issues ?? [];
  const rows = reading?.result.rows ?? [];
  const problems = useMemo(() => {
    const byCell = new Map<string, Issue[]>();
    for (const issue of reading?.result.issues ?? []) {
      if (issue.cell) byCell.set(issue.cell, [...(byCell.get(issue.cell) ?? []), issue]);
    }
    return byCell;
  }, [reading]);

  const leftOut = useMemo(() => rowsWithProblems(issues, reading?.headerRow ?? 0), [reading]);

  const { comparison, problem: comparisonProblem } = useComparison(source, reading, fields);
  const changes = useMemo(() => {
    const byCell = new Map<string, string>();
    if (!reading || !comparison) return { byCell, rows: new Map<string, number>() };
    const rows = rowsByKey(reading, comparison.key);
    const columnOf = new Map([...reading.fieldOfColumn].map(([column, field]) => [field, column]));
    for (const { row, changes } of comparison.update) {
      for (const { field, from } of changes) {
        const place = { row: rows.get(identity(row[comparison.key])) ?? -1, column: columnOf.get(field) ?? -1 };
        byCell.set(toAddress(place), from === null ? "It is empty there now." : `It is "${from}" there now.`);
      }
    }
    return { byCell, rows };
  }, [reading, comparison]);

  async function useTemplate(template: File) {
    try {
      const next = await readTemplate(new Uint8Array(await template.arrayBuffer()), fields);
      const dropped = fields.filter(({ name }) => !next.some((field) => field.name === name)).map(({ name }) => `"${name}"`);
      const question = `The template has no ${dropped.join(", ")}. Remove it from the list, with the names it has learned?`;
      if (dropped.length > 0 && !confirm(question)) return;
      dispatch({ type: "template", fields: next });
      setNotice(`The saved file will have the ${count(next.length, "column")} of "${template.name}".`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  async function open(next: File | undefined) {
    if (!next) return;
    if (!(await window.desktop.follow(next))) {
      setNotice(`"${next.name}" is not a spreadsheet. Choose an .xlsx, .xlsm, .csv, .tsv or .txt file.`);
    }
  }

  async function save() {
    if (!file) return;
    const saved = await window.desktop.save(
      `${file.name.replace(/\.[^.]+$/, "")} clean.xlsx`,
      await toCleanFile(fields, rows),
    );
    if (!saved) return;
    if ("name" in saved) {
      setNotice(
        `${count(rows.length, "row")} saved to "${saved.name}".` +
          (leftOut > 0 ? ` Left out: ${count(leftOut, "row")} with problems.` : ""),
      );
    }
    else if (saved.problem === "original") setNotice("Choose another name. The original file is never replaced.");
    else setNotice("The file could not be saved. If it is open in Excel, close it there and try again.");
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void open(event.dataTransfer.files[0]);
  }

  const chooser = (
    <input
      ref={picker}
      type="file"
      hidden
      accept=".xlsx,.xlsm,.csv,.tsv,.txt"
      onChange={(event) => {
        const next = event.target.files?.[0];
        void open(next);
        event.target.value = "";
      }}
    />
  );
  const dragProps = {
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: drop,
  };

  const updateBar = update && (
    <p className="update" role="status">
      Version {update} is ready.
      <button type="button" onClick={() => void window.desktop.restartToUpdate()}>Restart and update</button>
    </p>
  );

  if (!file) {
    return (
      <main className={`welcome ${dragging ? "dragging" : ""}`} {...dragProps}>
        {chooser}
        <h1>Drop a messy spreadsheet here</h1>
        <p>Excel or CSV. Every cell that could be read wrongly will be marked, and your file is never changed.</p>
        <button type="button" className="primary" onClick={() => picker.current?.click()}>
          Choose a file
        </button>
        <p className="notice" role="status">{notice}</p>
        {updateBar}
        <small>Version {__APP_VERSION__}</small>
      </main>
    );
  }

  const fileIssue = issues.find((issue) => !issue.cell && issue.code !== "missing_column");
  return (
    <main className={`work ${dragging ? "dragging" : ""}`} {...dragProps}>
      {chooser}
      <header>
        <div className="title">
          <h1>{file.name}</h1>
          <p role="status">
            {reading ? `${count(rows.length, "row")} ready, ${count(issues.length, "problem")}` : "Reading"}
          </p>
        </div>
        <button type="button" onClick={() => picker.current?.click()}>Open another</button>
        <button type="button" onClick={() => void window.desktop.openOutside()}>Open in Excel</button>
        <button type="button" className="primary" disabled={rows.length === 0} onClick={() => void save()}>
          Save {count(rows.length, "clean row")}
        </button>
      </header>
      <div className="messages">
        {updateBar}
        {file.problem && <p className="warning">{FILE_PROBLEMS[file.problem]}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <Questions issues={issues} options={options} onChange={(next) => dispatch({ type: "options", options: next })} />
      </div>
      <div className="panes">
        <section className="sheet" aria-label="The file">
          <SelectedCell
            place={selected}
            text={selected ? describe(selected, reading, problems, changes.byCell) : fileIssue?.message ?? ""}
            headerRow={reading?.headerRow ?? null}
            byHand={corrections.headerRow !== null}
            onHeader={(row) => dispatch({ type: "header", row })}
          />
          {reading && reading.cells.length > 0 && (
            <Grid
              reading={reading}
              problems={problems}
              changed={changes.byCell}
              fields={fields}
              selected={selected}
              onSelect={setSelected}
              onColumn={(column, title, field) =>
                dispatch({
                  type: "column",
                  column,
                  title,
                  field,
                  sameField: [...reading.fieldOfColumn].filter(([, name]) => name === field).map(([other]) => other),
                })
              }
            />
          )}
        </section>
        <aside>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" id="tab-problems" aria-controls="pane" aria-selected={tab === "problems"} onClick={() => setTab("problems")}>
              Problems <b>{issues.length}</b>
            </button>
            <button type="button" role="tab" id="tab-columns" aria-controls="pane" aria-selected={tab === "columns"} onClick={() => setTab("columns")}>
              Columns
            </button>
            <button type="button" role="tab" id="tab-changes" aria-controls="pane" aria-selected={tab === "changes"} onClick={() => setTab("changes")}>
              Changes
            </button>
          </div>
          <div id="pane" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "problems" && <Problems issues={issues} changes={file.changes} onSelect={setSelected} />}
            {tab === "columns" && (
              <FieldList fields={fields} mistake={mistake} dispatch={dispatch} onTemplate={(template) => void useTemplate(template)} />
            )}
            {tab === "changes" && (
              <Changes
                source={source}
                comparison={comparison}
                problem={comparisonProblem}
                leftOut={leftOut}
                onSource={setSource}
                onKey={(key) => {
                  const row = changes.rows.get(key);
                  const column = [...(reading?.fieldOfColumn ?? [])].find(([, field]) => field === comparison?.key)?.[0];
                  if (row !== undefined && column !== undefined) setSelected({ row, column });
                }}
              />
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

const rowsWithProblems = (issues: Issue[], headerRow: number) =>
  new Set(issues.flatMap(({ cell }) => (cell ? [toPlace(cell).row] : [])).filter((row) => row > headerRow)).size;

function describe(place: Place, reading: Reading | null, problems: Map<string, Issue[]>, changed: Map<string, string>): string {
  const found = problems.get(toAddress(place));
  if (found) return found.map((issue) => issue.message).join(" ");
  if (!reading) return "";
  const field = reading.fieldOfColumn.get(place.column);
  if (reading.result.totals.some(({ cell }) => toPlace(cell).row === place.row)) return "A totals row. It is skipped.";
  if (reading.headerRow === null) return "The column names were not found. Are they in this row?";
  if (place.row < reading.headerRow) return "Above the header row, so it is not read.";
  return field ? `Read as "${field}". ${changed.get(toAddress(place)) ?? ""}`.trim() : "This column is ignored.";
}

function SelectedCell(props: {
  place: Place | null;
  text: string;
  headerRow: number | null;
  byHand: boolean;
  onHeader: (row: number | null) => void;
}) {
  const { place, text, headerRow, byHand, onHeader } = props;
  return (
    <div className="bar">
      {place && <b>{toAddress(place)}</b>}
      <span>{text || "Select a cell to see how it is read."}</span>
      {place && place.row !== headerRow && (
        <button type="button" className={headerRow === null ? "primary" : "quiet"} onClick={() => onHeader(place.row)}>
          Take column names from row {place.row + 1}
        </button>
      )}
      {byHand && place?.row === headerRow && (
        <button type="button" onClick={() => onHeader(null)}>Find the column names automatically</button>
      )}
    </div>
  );
}

/** A value with two meanings is a question for the user. The answer counts for this file only. */
function Questions(props: { issues: Issue[]; options: ParseOptions; onChange: (options: ParseOptions) => void }) {
  const { issues, options, onChange } = props;
  const number = issues.find((issue) => issue.code === "ambiguous_number");
  const date = issues.find((issue) => issue.code === "ambiguous_date");
  return (
    <>
      {(number || options.decimalSeparator) && (
        <label className="question">
          In this file {number?.value ? `"${number.value}"` : "a number"} is written with
          <select
            value={options.decimalSeparator ?? ""}
            onChange={(event) => {
              const { decimalSeparator: _, ...rest } = options;
              const value = event.target.value as "" | "." | ",";
              onChange(value ? { ...rest, decimalSeparator: value } : rest);
            }}
          >
            <option value="">an unknown separator</option>
            <option value=".">a decimal point: 1,200.50</option>
            <option value=",">a decimal comma: 1.200,50</option>
          </select>
        </label>
      )}
      {(date || options.dateOrder) && (
        <label className="question">
          In this file {date?.value ? `"${date.value}"` : "a date"} starts with
          <select
            value={options.dateOrder ?? ""}
            onChange={(event) => {
              const { dateOrder: _, ...rest } = options;
              const value = event.target.value as "" | "dmy" | "mdy";
              onChange(value ? { ...rest, dateOrder: value } : rest);
            }}
          >
            <option value="">an unknown part</option>
            <option value="dmy">the day</option>
            <option value="mdy">the month</option>
          </select>
        </label>
      )}
    </>
  );
}

const MAX_LISTED = 500;

function Problems(props: { issues: Issue[]; changes: number; onSelect: (place: Place) => void }) {
  const { issues, changes, onSelect } = props;
  return (
    <>
      <p className="hint">
        {issues.length === 0
          ? "Every row is ready to save."
          : "Fix these in Excel and save the file there. This list updates by itself."}
        {changes > 0 && ` Updated ${changes === 1 ? "once" : `${changes} times`}.`}
      </p>
      <ol className="problems">
        {issues.slice(0, MAX_LISTED).map((issue, index) => (
          <li key={index}>
            <button type="button" disabled={!issue.cell} onClick={() => issue.cell && onSelect(toPlace(issue.cell))}>
              <b>{issue.cell ?? "File"}</b>
              <span>{issue.message}</span>
            </button>
          </li>
        ))}
      </ol>
      {issues.length > MAX_LISTED && <p className="hint">The first {MAX_LISTED} of {issues.length} are listed.</p>}
    </>
  );
}
