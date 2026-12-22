import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Cell, Issue } from "messy-sheet";
import { columnLetters, toAddress, toPlace, type Place } from "./address";
import type { Field } from "./fields";
import type { Reading } from "./reading";

const ROW_HEIGHT = 32;
/** Column letters and the choice of the field stay in view while the rows scroll. */
const HEAD_HEIGHT = 68;
const NUMBER_WIDTH = 56;
const EXTRA_ROWS = 8;
const MAX_COLUMNS = 200;

const cellText = (cell: Cell) => {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? "" : cell.toISOString().slice(0, 10);
  return String(cell);
};

/** Only the rows in view are in the page, so a file with 100,000 rows scrolls as fast as a small one. */
export function Grid(props: {
  reading: Reading;
  problems: Map<string, Issue[]>;
  changed: Map<string, string>;
  fields: Field[];
  selected: Place | null;
  onSelect: (place: Place) => void;
  onColumn: (column: number, title: string, field: string | null) => void;
}) {
  const { reading, problems, changed, fields, selected, onSelect, onColumn } = props;
  const { cells, headerRow, fieldOfColumn } = reading;
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });

  const widths = useMemo(() => {
    const sample = cells.slice(0, 200);
    const columns = Math.min(MAX_COLUMNS, cells.reduce((most, row) => Math.max(most, row.length), 1));
    return Array.from({ length: columns }, (_, column) => {
      const longest = Math.max(0, ...sample.map((row) => cellText(row[column]).length));
      return Math.min(300, Math.max(124, longest * 8 + 24));
    });
  }, [cells]);
  const totalRows = useMemo(() => new Set(reading.result.totals.map(({ cell }) => toPlace(cell).row)), [reading]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setView({ top: element.scrollTop, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element || !selected) return;
    const top = selected.row * ROW_HEIGHT;
    const left = widths.slice(0, selected.column).reduce((sum, width) => sum + width, 0);
    const width = widths[selected.column] ?? 0;
    const height = element.clientHeight - HEAD_HEIGHT;
    if (top < element.scrollTop || top + ROW_HEIGHT > element.scrollTop + height) element.scrollTop = top - height / 2;
    if (left < element.scrollLeft) element.scrollLeft = left;
    const right = NUMBER_WIDTH + left + width - element.clientWidth;
    if (right > element.scrollLeft) element.scrollLeft = right;
  }, [selected, widths]);

  function move(event: KeyboardEvent) {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (!step || event.target !== box.current) return;
    event.preventDefault();
    const [down = 0, right = 0] = step;
    const from = selected ?? { row: 0 - down, column: 0 - right };
    onSelect({
      row: Math.min(cells.length - 1, Math.max(0, from.row + down)),
      column: Math.min(widths.length - 1, Math.max(0, from.column + right)),
    });
  }

  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - EXTRA_ROWS);
  const last = Math.min(cells.length, Math.ceil((view.top + view.height) / ROW_HEIGHT) + EXTRA_ROWS);
  const template = { gridTemplateColumns: `${NUMBER_WIDTH}px ${widths.map((width) => `${width}px`).join(" ")}` };
  const total = NUMBER_WIDTH + widths.reduce((sum, width) => sum + width, 0);

  return (
    <div
      ref={box}
      className="grid"
      role="grid"
      tabIndex={0}
      aria-label="Cells of the file"
      aria-rowcount={cells.length}
      aria-colcount={widths.length}
      aria-activedescendant={selected ? `cell-${toAddress(selected)}` : undefined}
      onKeyDown={move}
      onScroll={(event) => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}
    >
      <div className="head" role="row" style={{ ...template, width: total, height: HEAD_HEIGHT }}>
        <span className="number" />
        {widths.map((_, column) => {
          const field = fieldOfColumn.get(column);
          const title = headerRow === null ? "" : cellText(cells[headerRow]?.[column]);
          return (
            <div key={column} role="columnheader" className={field ? "known" : ""}>
              <span>{columnLetters(column)}</span>
              {headerRow !== null && (
                <select
                  aria-label={`Column ${columnLetters(column)}${title ? `, ${title}` : ""} is read as`}
                  value={field ?? ""}
                  onChange={(event) => onColumn(column, title, event.target.value || null)}
                >
                  <option value="">ignored</option>
                  {fields.map(({ name }) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ height: cells.length * ROW_HEIGHT, width: total, position: "relative" }}>
        {cells.slice(first, last).map((line, offset) => {
          const row = first + offset;
          const kind = row === headerRow ? "header" : totalRows.has(row) || (headerRow !== null && row < headerRow) ? "skipped" : "";
          return (
            <div key={row} role="row" aria-rowindex={row + 1} className={`row ${kind}`} style={{ ...template, top: row * ROW_HEIGHT, height: ROW_HEIGHT }}>
              <span className="number" role="rowheader">{row + 1}</span>
              {widths.map((_, column) => {
                const address = toAddress({ row, column });
                const isSelected = selected?.row === row && selected.column === column;
                const names = [
                  problems.has(address) && "problem",
                  changed.has(address) && "changed",
                  isSelected && "selected",
                  headerRow !== null && !fieldOfColumn.has(column) && "ignored",
                  typeof line[column] === "number" && "amount",
                ];
                return (
                  <span
                    key={column}
                    id={`cell-${address}`}
                    role="gridcell"
                    aria-selected={isSelected}
                    className={names.filter(Boolean).join(" ")}
                    onClick={() => onSelect({ row, column })}
                  >
                    {cellText(line[column])}
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
