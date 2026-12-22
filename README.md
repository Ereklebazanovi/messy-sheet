# messy-sheet

[![CI](https://github.com/Ereklebazanovi/messy-sheet/actions/workflows/ci.yml/badge.svg)](https://github.com/Ereklebazanovi/messy-sheet/actions/workflows/ci.yml)

Reads messy Excel and CSV files into typed rows, tells you exactly which cells it could not trust, and plans the
changes before you write anything.

**[Try it with your own file](https://ereklebazanovi.github.io/messy-sheet/)**. The file stays in your browser.

Not a developer? [Messy Sheet for Windows](https://github.com/Ereklebazanovi/messy-sheet/tree/main/desktop) does the same
in a window and can write the changes to Firestore.

```ts
import { defineSheet, parseSheet, planChanges } from "messy-sheet";

const products = defineSheet({
  code: { type: "text", synonyms: ["SKU", "კოდი", "артикул"], key: true },
  name: { type: "text", synonyms: ["Product", "დასახელება"], required: true },
  price: { type: "money", synonyms: ["Unit price", "ფასი", "цена"], required: true },
  stock: { type: "integer", synonyms: ["Qty"] },
});

const { rows, issues } = await parseSheet(file, products);

rows[0]; // { code: "00123", name: "Desk lamp", price: 25.5, stock: null }
issues[0]; // { cell: "C14", code: "ambiguous_number", field: "price", value: "1,200", message: "..." }

const plan = planChanges(products, rows, existingProducts);
plan.update[0]?.changes; // [{ field: "price", from: 22, to: 25.5 }]
```

`rows` is typed from the definition: here `price` is `number` and `stock` is `number | null`.

## Why

People send spreadsheets with a title above the table, a header in another language, prices typed as `25,50 ₾`, and
a totals row at the end. Most readers give you the cells and leave the rest to you. The dangerous part is not the
file that fails, it is the file that is read wrongly without a word. So the rule here is: **a value with two
meanings is reported, never guessed**.

## Install

```sh
npm install messy-sheet
```

It needs Node.js 22.12 or newer, or a current browser. The package is ES modules only.

```ts
// Node.js
import { readFile } from "node:fs/promises";
await parseSheet(await readFile("products.xlsx"), products);

// Browser: a file input, a drop, or a fetch response
await parseSheet(input.files[0], products);
await parseSheet(await fetch("/products.csv"), products);
```

## What it handles

| In the file | What you get |
| --- | --- |
| Title and empty rows above the table | The row that names the most known columns is the header |
| `PRICE *`, `Price (₾)`, `unit_price`, `ფასი` | Matched to your field through its name and synonyms |
| Two columns that mean the same field | `duplicate_column` on both, no rows are read |
| `25,50 ₾`, `12.5`, `$ 25.99` | `25.5`, `12.5`, `25.99` |
| `1,200` | `ambiguous_number`, unless you set `decimalSeparator` |
| `03/04/2026` | `ambiguous_date`, unless you set `dateOrder` |
| `25/03/2026`, `5.3.2026` | `"2026-03-25"`, `"2026-03-05"` |
| The size `3-5` that Excel turned into a date | `date_in_text` |
| `#N/A`, `#REF!` | `formula_error` |
| `00123`, as text or as a number shown with zeros | `"00123"` |
| The same key on two rows | `duplicate_key` on both |
| `Total:`, `სულ ჯამში:`, `Итого` at the end | Skipped, and listed in `totals` |
| CSV with `,` `;` or tabs, UTF-8 or UTF-16 | The delimiter and the encoding are detected |
| Old `.xls`, a password, a damaged file | `unsupported_file` or `unreadable_file`, never an exception |

## API

### `defineSheet(fields)`

Each field has a `type` and can have `synonyms`, `required` and `key`. The name of the field always counts as a
column name. A `key` field is required and unique, and only one field can be the key. If one column name could mean
two fields, `defineSheet` throws, because that is a mistake in the code and not in the file.

| `type` | Value | Notes |
| --- | --- | --- |
| `text` | `string` | Extra spaces are removed, line breaks are kept |
| `integer` | `number` | |
| `money` | `number` | At most 2 decimals. The currency sign is ignored |
| `date` | `string` | `"2026-03-05"`. A date in a sheet has no time zone, so a `Date` could show another day |
| `boolean` | `boolean` | yes/no, true/false, 1/0, კი/არა, да/нет |

`RowOf<typeof products>` is the type of one row.

### `parseSheet(file, sheet, options?)`

Takes a `File`, `Blob`, `Response`, `ArrayBuffer` or bytes, and returns:

- `rows`: rows without a single problem. A row with an issue is never here.
- `issues`: every problem at once. `code` is stable, so you can show your own translated text. `message` is English.
- `header`: which column was read as which field, and which columns were ignored.
- `totals`: the totals rows that were skipped.
- `cells`: the raw cells, for showing the problems in place.

Options: `decimalSeparator: "." | ","` and `dateOrder: "dmy" | "mdy"`.

`parseCells(cells, sheet, options?)` does the same for an array of rows that you already have.

### `planChanges(sheet, rows, existing)`

Compares by the key field, ignoring letter case, and returns `create`, `update` with the old and the new value of
each changed field, `unchanged`, and `conflicts` for keys that belong to several existing records. An empty cell
never erases a value, and a record that is missing from the file is left alone. Nothing is written: that is up to you.

## Limits

- Only the first sheet is read, and a header that takes two rows is not supported.
- Old `.xls` files are not supported.
- The currency is ignored, so `$25` and `25 ₾` in one column both become `25`.
- The whole file is held in memory.

## Development

```sh
npm install
npm test
npm run demo
npm run check # everything that CI runs
```

`.xlsx` files are unpacked by [read-excel-file](https://gitlab.com/catamphetamine/read-excel-file).

## License

MIT
