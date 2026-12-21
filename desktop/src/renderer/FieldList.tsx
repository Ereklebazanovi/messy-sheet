import { useEffect, useState, type Dispatch } from "react";
import type { FieldType } from "messy-sheet";
import type { Field } from "./fields";
import type { Action } from "./state";

const TYPES: { type: FieldType; label: string }[] = [
  { type: "text", label: "Text" },
  { type: "integer", label: "Whole number" },
  { type: "money", label: "Money" },
  { type: "date", label: "Date" },
  { type: "boolean", label: "Yes or no" },
];

export function FieldList(props: { fields: Field[]; mistake: string; dispatch: Dispatch<Action> }) {
  const { fields, mistake, dispatch } = props;
  return (
    <>
      <p className="hint">What to look for in every file. When you choose a column in the sheet, its title is added here.</p>
      {mistake && <p className="warning" role="alert">{mistake}</p>}
      <ul className="fields">
        {fields.map((field, index) => {
          const change = (value: Partial<Field>) => dispatch({ type: "change", index, change: value });
          return (
            <li key={index}>
              <div className="line">
                <TextBox label="Field name" value={field.name} onCommit={(name) => change({ name })} />
                <select aria-label={`Type of ${field.name}`} value={field.type} onChange={(event) => change({ type: event.target.value as FieldType })}>
                  {TYPES.map(({ type, label }) => (
                    <option key={type} value={type}>{label}</option>
                  ))}
                </select>
                <button type="button" className="quiet" aria-label={`Remove ${field.name}`} onClick={() => dispatch({ type: "remove", index })}>
                  Remove
                </button>
              </div>
              <div className="line">
                <label>
                  <input type="checkbox" checked={field.key} onChange={(event) => change({ key: event.target.checked })} />
                  Unique code of a row
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={field.required || field.key}
                    disabled={field.key}
                    onChange={(event) => change({ required: event.target.checked })}
                  />
                  Required
                </label>
              </div>
              <ul className="names" aria-label={`Other names of ${field.name}`}>
                {field.synonyms.map((name) => (
                  <li key={name}>
                    {name}
                    <button
                      type="button"
                      aria-label={`Forget ${name}`}
                      onClick={() => change({ synonyms: field.synonyms.filter((other) => other !== name) })}
                    >
                      ×
                    </button>
                  </li>
                ))}
                <li className="add">
                  <TextBox
                    label={`Another name of ${field.name}`}
                    placeholder="Another name"
                    value=""
                    onCommit={(name) => !field.synonyms.includes(name) && change({ synonyms: [...field.synonyms, name] })}
                  />
                </li>
              </ul>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => dispatch({ type: "add" })}>Add a field</button>
    </>
  );
}

/** Reports the text on Enter or when the user leaves the box, not after every letter. */
function TextBox(props: { label: string; value: string; placeholder?: string; onCommit: (value: string) => void }) {
  const { label, value, placeholder, onCommit } = props;
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const text = draft.trim();
    if (text && text !== value) onCommit(text);
    setDraft(text && value ? text : value);
  };
  return (
    <input
      type="text"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && commit()}
    />
  );
}
