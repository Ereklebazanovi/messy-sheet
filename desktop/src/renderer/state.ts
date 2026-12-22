import type { ParseOptions } from "messy-sheet";
import type { FileUpdate } from "../shared/api";
import { learnName, type Field } from "./fields";
import { NO_CORRECTIONS, type Corrections } from "./reading";

export interface OpenFile {
  id: number;
  name: string;
  bytes: Uint8Array | null;
  problem: "missing" | "unreadable" | "too_large" | null;
  /** How many times the file was read again after a change. */
  changes: number;
}

export interface State {
  fields: Field[];
  file: OpenFile | null;
  corrections: Corrections;
  options: ParseOptions;
}

export type Action =
  | { type: "file"; update: FileUpdate }
  | { type: "column"; column: number; title: string; field: string | null; sameField: number[] }
  | { type: "header"; row: number | null }
  | { type: "options"; options: ParseOptions }
  | { type: "template"; fields: Field[] }
  | { type: "add" }
  | { type: "remove"; index: number }
  | { type: "change"; index: number; change: Partial<Field> };

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "file": {
      const { update } = action;
      const previous = state.file?.id === update.id ? state.file : null;
      const file: OpenFile = {
        id: update.id,
        name: update.name,
        // A file that disappeared keeps its last content on the screen
        bytes: "bytes" in update ? update.bytes : (previous?.bytes ?? null),
        problem: "problem" in update ? update.problem : null,
        changes: previous ? previous.changes + 1 : 0,
      };
      // Corrections belong to one file, but they survive its changes in Excel
      if (previous) return { ...state, file };
      return { ...state, file, corrections: NO_CORRECTIONS, options: {} };
    }
    case "column": {
      const columns = { ...state.corrections.columns, [action.column]: action.field };
      if (action.field !== null) {
        // The user pointed at the right column, so the other ones with this meaning are not it
        for (const other of action.sameField) if (other !== action.column) columns[other] = null;
      }
      const fields = action.field === null ? state.fields : learnName(state.fields, action.field, action.title);
      return { ...state, fields, corrections: { ...state.corrections, columns } };
    }
    case "header":
      return { ...state, corrections: { headerRow: action.row, columns: {} } };
    case "options":
      return { ...state, options: action.options };
    case "template": {
      const names = new Set(action.fields.map(({ name }) => name));
      const columns = Object.entries(state.corrections.columns).filter(([, field]) => field === null || names.has(field));
      return { ...state, fields: action.fields, corrections: { ...state.corrections, columns: Object.fromEntries(columns) } };
    }
    case "add": {
      const names = new Set(state.fields.map(({ name }) => name));
      let number = state.fields.length + 1;
      while (names.has(`field${number}`)) number++;
      const field: Field = { name: `field${number}`, type: "text", synonyms: [], required: false, key: false };
      return { ...state, fields: [...state.fields, field] };
    }
    case "remove": {
      const removed = state.fields[action.index]?.name;
      const fields = state.fields.filter((_, index) => index !== action.index);
      const columns = Object.entries(state.corrections.columns).filter(([, field]) => field !== removed);
      return { ...state, fields, corrections: { ...state.corrections, columns: Object.fromEntries(columns) } };
    }
    case "change": {
      const { index, change } = action;
      const before = state.fields[index]?.name;
      const fields = state.fields.map((field, i) => {
        if (i === index) return { ...field, ...change };
        // Only one field can be the key
        return change.key ? { ...field, key: false } : field;
      });
      if (change.name === undefined) return { ...state, fields };
      const columns = Object.entries(state.corrections.columns).map(
        ([column, field]) => [column, field === before ? change.name : field] as const,
      );
      return { ...state, fields, corrections: { ...state.corrections, columns: Object.fromEntries(columns) as Corrections["columns"] } };
    }
  }
}
