import { defineSheet, type FieldDefinitions, type FieldType, type Sheet } from "messy-sheet";

export interface Field {
  name: string;
  type: FieldType;
  /** Other column names that mean this field. */
  synonyms: string[];
  required: boolean;
  key: boolean;
}

const field = (name: string, type: FieldType, synonyms: string[], rule?: "required" | "key"): Field => ({
  name,
  type,
  synonyms,
  required: rule === "required",
  key: rule === "key",
});

/** A price list, because that is what people send most often. The user can change all of it. */
export const DEFAULT_FIELDS: Field[] = [
  field("code", "text", ["SKU", "Product code", "Article", "კოდი", "არტიკული", "артикул", "код"], "key"),
  field("name", "text", ["Product", "Product name", "დასახელება", "სახელი", "наименование", "название"], "required"),
  field("price", "money", ["Unit price", "ფასი", "ერთეულის ფასი", "цена"], "required"),
  field("stock", "integer", ["Qty", "Quantity", "რაოდენობა", "მარაგი", "ნაშთი", "количество", "остаток"]),
];

/** Throws with a message for the user when the list has a mistake. */
export function toSheet(fields: Field[]): Sheet {
  const definitions: FieldDefinitions = {};
  for (const { name, type, synonyms, required, key } of fields) {
    if (!name.trim()) throw new Error("Every field needs a name");
    if (Object.hasOwn(definitions, name)) throw new Error(`Two fields are called "${name}"`);
    definitions[name] = { type, synonyms, required, key };
  }
  return defineSheet(definitions);
}

/** Remembers a title for the next file. If the title already means something else, nothing changes. */
export function learnName(fields: Field[], fieldName: string, title: string): Field[] {
  const name = title.trim();
  if (!name) return fields;
  const learned = fields.map((item) => {
    const synonyms = item.synonyms.filter((synonym) => synonym !== name);
    return { ...item, synonyms: item.name === fieldName ? [...synonyms, name] : synonyms };
  });
  try {
    toSheet(learned);
    return learned;
  } catch {
    return fields;
  }
}

const STORAGE_KEY = "fields";

export function loadFields(): Field[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Field[] | null;
    if (saved) toSheet(saved);
    return saved ?? DEFAULT_FIELDS;
  } catch {
    return DEFAULT_FIELDS;
  }
}

export const saveFields = (fields: Field[]) => localStorage.setItem(STORAGE_KEY, JSON.stringify(fields));
