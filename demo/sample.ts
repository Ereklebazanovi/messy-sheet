import type { FieldDefinitions } from "../src/index.js";
import { xlsx } from "../test/xlsx.js";

/** Every name, code and price here is invented. */
export const sampleFields: FieldDefinitions = {
  code: { type: "text", synonyms: ["SKU", "კოდი", "артикул"], key: true },
  name: { type: "text", synonyms: ["Product", "Product name", "დასახელება", "наименование"], required: true },
  size: { type: "text", synonyms: ["ზომა", "размер"] },
  price: { type: "money", synonyms: ["Unit price", "ფასი", "цена"], required: true },
  stock: { type: "integer", synonyms: ["Qty", "Quantity", "რაოდენობა", "количество"] },
  added: { type: "date", synonyms: ["Date added", "თარიღი", "дата"] },
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export const sampleFile = () =>
  xlsx([
    [null, "Price list, spring 2026"],
    [],
    [null, "SKU *", "დასახელება", "Размер", "Price (₾)", "Qty.", "Date added", "Shelf"],
    [null, { value: 123, format: "00000" }, "Desk lamp", null, "25,50 ₾", 4, day("2026-02-10"), "A1"],
    [null, "LMP-2", "Floor lamp", null, "1,200", 2, day("2026-02-11"), "A1"],
    [null, "LMP-3", "Kids lamp", day("2026-05-03"), 30, 6, "12.02.2026", "A2"],
    [null, "TBL-1", "Oak table", "120 x 80", 640, 3, "15.02.2026", "B2"],
    [null, "TBL-2", null, "60 x 60", { error: "#N/A" }, 2.5, "03/04/2026", "B2"],
    [],
    [null, "CHR-1", "Folding chair", "M", 48, 12, day("2026-01-20"), "C1"],
    [null, "CHR-7", "Bar stool", "L", 75, 5, day("2026-03-01"), "C1"],
    [null, "chr-7", "Bar stool, black", "L", 79, 1, day("2026-03-01"), "C1"],
    [null, "SHF-4", "Wall shelf", "80 cm", 35.9, null, "2026-03-02", "C3"],
    [null, null, "სულ ჯამში:", null, null, 35.5],
  ]);

/** What the shop already has, to show the plan of changes. */
export const sampleRecords = [
  { code: "00123", name: "Desk lamp", size: null, price: 22, stock: 9, added: "2026-02-10" },
  { code: "CHR-1", name: "Folding chair", size: "M", price: 48, stock: 12, added: "2026-01-20" },
  { code: "SHF-4", name: "Wall shelf", size: "80 cm", price: 32.5, stock: 7, added: "2026-03-02" },
];
