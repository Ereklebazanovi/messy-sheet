import { cellAddress, cellText } from "../src/cells.js";
import {
  defineSheet,
  parseSheet,
  planChanges,
  type FieldDefinitions,
  type FieldType,
  type FileSource,
  type ParseResult,
  type Sheet,
} from "../src/index.js";
import { sampleFields, sampleFile, sampleRecords } from "./sample.js";

const MAX_ROWS = 300;
const TYPES: FieldType[] = ["text", "integer", "money", "date", "boolean"];

interface FieldInput {
  name: string;
  type: FieldType;
  synonyms: string;
  required: boolean;
  key: boolean;
}

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

/** Everything from the file goes through text nodes, so a cell can never become HTML. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const show = (value: unknown) => (value === null || value === undefined ? "empty" : String(value));

let source: { file: FileSource; name: string; isSample: boolean };
let inputs: FieldInput[] = [];
let latest = 0;

const toInputs = (fields: FieldDefinitions): FieldInput[] =>
  Object.entries(fields).map(([name, field]) => ({
    name,
    type: field.type,
    synonyms: (field.synonyms ?? []).join(", "),
    required: field.required ?? false,
    key: field.key ?? false,
  }));

const names = (input: FieldInput) => input.synonyms.split(",").map((name) => name.trim()).filter(Boolean);

function toFields(): FieldDefinitions {
  const fields: FieldDefinitions = {};
  for (const input of inputs) {
    const name = input.name.trim();
    if (!name) throw new Error("Every field needs a name");
    if (Object.hasOwn(fields, name)) throw new Error(`Two fields are called "${name}"`);
    fields[name] = { type: input.type, synonyms: names(input), required: input.required, key: input.key };
  }
  return fields;
}

async function update() {
  const run = ++latest;
  $("fields-error").textContent = "";
  let sheet: Sheet;
  try {
    sheet = defineSheet(toFields());
  } catch (error) {
    $("fields-error").textContent = error instanceof Error ? error.message : String(error);
    return;
  }
  $("code").textContent = toCode();
  const result = await parseSheet(source.file, sheet);
  // A newer file or list was chosen while this one was being read
  if (run !== latest) return;
  $("sheet-title").textContent = source.isSample ? "Sample price list" : source.name;
  $("summary").textContent = summary(result);
  renderGrid(result);
  renderProblems(result);
  renderRows(result);
  $("plan-section").hidden = !source.isSample;
  if (source.isSample) renderPlan(sheet, result);
}

function summary({ rows, issues, totals }: ParseResult): string {
  const parts = [`${count(rows.length, "row")} ready`, count(issues.length, "problem")];
  if (totals.length > 0) parts.push(`${count(totals.length, "totals row")} skipped`);
  return parts.join(", ");
}

function renderGrid({ cells, header, issues, totals }: ParseResult) {
  const problems = Map.groupBy(issues, (issue) => issue.cell);
  const totalRows = new Set(totals.map(({ cell }) => Number(/\d+$/.exec(cell)?.[0]) - 1));
  const fieldOf = new Map(Object.entries(header?.columns ?? {}).map(([field, column]) => [column, field]));
  const width = Math.min(40, Math.max(0, ...cells.slice(0, MAX_ROWS).map((row) => row.length)));
  $("grid").replaceChildren();
  select(null, "Select a cell to see how it was read.");
  if (cells.length === 0) {
    $("grid").append(el("p", { className: "empty", textContent: "There is nothing to show from this file." }));
    return;
  }

  const letters = Array.from({ length: width }, (_, c) => el("th", { scope: "col" }, cellAddress(0, c).slice(0, -1)));
  const body = cells.slice(0, MAX_ROWS).map((row, r) => {
    const line = el("tr", {}, el("th", { scope: "row" }, String(r + 1)));
    if (r === header?.row) line.className = "header";
    if (totalRows.has(r)) line.className = "totals";
    for (let c = 0; c < width; c++) {
      const address = cellAddress(r, c);
      const text = cellText(row[c]);
      const found = problems.get(address);
      const field = fieldOf.get(c);
      const cell = el("td", { id: `cell-${address}` });
      if (typeof row[c] === "number") cell.classList.add("number");
      if (found) cell.classList.add("problem");
      if (header && r >= header.row && !field && !found) cell.classList.add("ignored");
      if (r === header?.row && field) cell.append(el("small", {}, field));
      let hint = text ? `"${text}"` : "Empty.";
      if (found) hint = found.map((issue) => issue.message).join(" ");
      else if (r === header?.row && text) hint = field ? `Read as the field "${field}".` : "Not in the list of columns, so it is ignored.";
      else if (totalRows.has(r)) hint = "A totals row, skipped.";
      const button = el("button", { type: "button", onclick: () => select(address, hint) }, text);
      button.setAttribute("aria-label", `${address} ${text}${found ? `, problem: ${hint}` : ""}`);
      button.tabIndex = found ? 0 : -1;
      cell.append(button);
      line.append(cell);
    }
    return line;
  });
  $("grid").append(el("table", {}, el("thead", {}, el("tr", {}, el("td"), ...letters)), el("tbody", {}, ...body)));
  if (cells.length > MAX_ROWS) {
    $("grid").append(el("p", { className: "empty" }, `The first ${MAX_ROWS} of ${cells.length} rows are shown. All of them were read.`));
  }
}

function select(address: string | null, text: string) {
  document.querySelector("td.selected")?.classList.remove("selected");
  $("bar-cell").textContent = address ?? "";
  $("bar-text").textContent = text;
  if (address === null) return;
  const cell = document.getElementById(`cell-${address}`);
  cell?.classList.add("selected");
  cell?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function renderProblems({ issues }: ParseResult) {
  $("problems-title").textContent = issues.length === 0 ? "No problems" : count(issues.length, "problem");
  $("problems").replaceChildren(
    ...issues.slice(0, MAX_ROWS).map((issue) => {
      const text = el("span", {}, issue.message);
      if (!issue.cell) return el("li", {}, el("div", {}, el("b", {}, "File"), text));
      const { cell } = issue;
      return el("li", {}, el("button", { type: "button", onclick: () => select(cell, issue.message) }, el("b", {}, cell), text));
    }),
  );
}

function renderRows({ rows }: ParseResult) {
  if (rows.length === 0) {
    $("rows").replaceChildren(el("p", { className: "empty" }, "No row is ready yet. Fix the problems above, or change the list of columns below."));
    return;
  }
  const fields = inputs.map((input) => input.name.trim());
  const head = fields.map((field) => el("th", { scope: "col" }, field));
  const body = rows.slice(0, MAX_ROWS).map((row) =>
    el("tr", {}, ...fields.map((field) => {
      const value = row[field] ?? null;
      const className = value === null ? "null" : typeof value;
      return el("td", { className }, value === null ? "null" : typeof value === "string" ? `"${value}"` : String(value));
    })),
  );
  $("rows").replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ...head)), el("tbody", {}, ...body)));
}

function renderPlan(sheet: Sheet, { rows }: ParseResult) {
  const key = inputs.find((input) => input.key)?.name.trim();
  if (!key) {
    $("plan").replaceChildren(el("p", {}, "Mark one field as the key to compare the rows with the shop."));
    return;
  }
  const records: Record<string, string | number | boolean | null>[] = sampleRecords;
  const plan = planChanges(sheet, rows, records);
  const group = (title: string, items: HTMLElement[]) =>
    el("div", {}, el("h3", {}, title), items.length > 0 ? el("ul", {}, ...items) : el("p", { className: "empty" }, "Nothing"));
  $("plan").replaceChildren(
    group("Create", plan.create.map((row) => el("li", {}, el("b", {}, show(row[key])), ` ${show(row["name"])}`))),
    group("Update", plan.update.map(({ row, changes }) =>
      el("li", {}, el("b", {}, show(row[key])), ...changes.map(({ field, from, to }) =>
        el("span", { className: "change" }, `${String(field)} `, el("del", {}, show(from)), " ", el("ins", {}, show(to))),
      )),
    )),
    group("Unchanged", plan.unchanged.map((record) => el("li", {}, el("b", {}, show(record[key])), ` ${show(record["name"])}`))),
  );
}

function renderFields() {
  const head = ["Field", "Type", "Other names", "Required", "Key", ""].map((title) => el("th", { scope: "col" }, title));
  const body = inputs.map((input) => {
    const text = (property: "name" | "synonyms", label: string) => {
      const box = el("input", { type: "text", value: input[property], className: property });
      box.setAttribute("aria-label", label);
      box.oninput = () => {
        input[property] = box.value;
        void update();
      };
      return box;
    };
    const type = el("select", {}, ...TYPES.map((name) => el("option", { value: name, selected: name === input.type }, name)));
    type.setAttribute("aria-label", "Type");
    type.onchange = () => {
      input.type = type.value as FieldType;
      void update();
    };
    const check = (property: "required" | "key", label: string) => {
      const box = el("input", { type: "checkbox", checked: input[property] });
      box.setAttribute("aria-label", label);
      box.onchange = () => {
        // Only one field can be the key
        if (property === "key") for (const other of inputs) other.key = false;
        input[property] = box.checked;
        if (property === "key") renderFields();
        void update();
      };
      return box;
    };
    const remove = el("button", { type: "button" }, "Remove");
    remove.onclick = () => {
      inputs = inputs.filter((other) => other !== input);
      renderFields();
      void update();
    };
    const parts = [text("name", "Field name"), type, text("synonyms", "Other names"), check("required", "Required"), check("key", "Key"), remove];
    return el("tr", {}, ...parts.map((part) => el("td", {}, part)));
  });
  $("fields").replaceChildren(el("thead", {}, el("tr", {}, ...head)), el("tbody", {}, ...body));
}

function toCode(): string {
  const lines = inputs.map((input) => {
    const name = /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(input.name.trim()) ? input.name.trim() : JSON.stringify(input.name.trim());
    const parts = [`type: "${input.type}"`];
    if (names(input).length > 0) parts.push(`synonyms: ${JSON.stringify(names(input)).replaceAll('","', '", "')}`);
    if (input.required) parts.push("required: true");
    if (input.key) parts.push("key: true");
    return `  ${name}: { ${parts.join(", ")} },`;
  });
  return [
    'import { defineSheet, parseSheet } from "messy-sheet";',
    "",
    "const sheet = defineSheet({",
    ...lines,
    "});",
    "const { rows, issues } = await parseSheet(file, sheet);",
  ].join("\n");
}

function open(file: File) {
  source = { file, name: file.name, isSample: false };
  void update();
}

function showSample() {
  source = { file: sampleFile(), name: "sample", isSample: true };
  inputs = toInputs(sampleFields);
  renderFields();
  void update();
}

const picker = $<HTMLInputElement>("file");
picker.onchange = () => {
  const file = picker.files?.[0];
  // Choosing the same file again, after fixing it in Excel, must also count
  picker.value = "";
  if (file) open(file);
};
$("sample").onclick = showSample;
$("add").onclick = () => {
  inputs.push({ name: `field${inputs.length + 1}`, type: "text", synonyms: "", required: false, key: false });
  renderFields();
  void update();
};
$<HTMLAnchorElement>("download").href = URL.createObjectURL(new Blob([sampleFile().slice()]));

window.ondragover = (event) => {
  event.preventDefault();
  $("drop").hidden = false;
};
window.ondragleave = (event) => {
  if (!event.relatedTarget) $("drop").hidden = true;
};
window.ondrop = (event) => {
  event.preventDefault();
  $("drop").hidden = true;
  const file = event.dataTransfer?.files[0];
  if (file) open(file);
};

showSample();
