import { useEffect, useRef, useState, type Dispatch } from "react";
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

export function FieldList(props: {
  fields: Field[];
  mistake: string;
  dispatch: Dispatch<Action>;
  onTemplate: (template: File) => void;
}) {
  const { fields, mistake, dispatch, onTemplate } = props;
  const picker = useRef<HTMLInputElement>(null);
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
              <div className="line">
                <label className="title-box">
                  Saved as
                  <TextBox label={`Column title of ${field.name} in the saved file`} value={field.title || field.name} onCommit={(title) => change({ title })} />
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
      <input
        ref={picker}
        id="template-file"
        type="file"
        hidden
        accept=".xlsx,.xlsm,.csv,.tsv,.txt"
        onChange={(event) => {
          const template = event.target.files?.[0];
          if (template) onTemplate(template);
          event.target.value = "";
        }}
      />
      <button type="button" className="wide" onClick={() => dispatch({ type: "add" })}>Add a field</button>
      <button type="button" className="wide" onClick={() => picker.current?.click()}>Take the columns of a template</button>
      <p className="hint">The saved file will have the same columns, in the same order, as the file that you choose.</p>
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
