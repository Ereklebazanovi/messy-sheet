import { defineSheet, type FieldDefinitions, type FieldType, type Sheet } from "messy-sheet";

export interface Field {
  /** Also the name of the field in the database. */
  name: string;
  /** The column title in the saved file. Without it the title is the name. */
  title?: string;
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

/** The form in which the library compares column names. Throws if the title has no text. */
const comparable = (title: string) => [...defineSheet({ [title]: { type: "text" } }).headers.keys()][0] ?? "";

/**
 * Takes the columns of a template, in its order, so that the saved file has the same shape. A known
 * column keeps its type and names. A new one is text, because text is the only type that loses nothing.
 */
export function fieldsOfTemplate(fields: Field[], titles: string[]): Field[] {
  const { headers } = toSheet(fields);
  const result: Field[] = [];
  for (const title of titles) {
    const known = fields.find(({ name }) => name === headers.get(comparable(title)));
    if (known && result.some(({ name }) => name === known.name)) {
      throw new Error(`Two columns of the template mean "${known.name}". The second one is "${title}".`);
    }
    result.push(known ? { ...known, title } : { ...field(title, "text", []), title });
  }
  toSheet(result);
  return result;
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
