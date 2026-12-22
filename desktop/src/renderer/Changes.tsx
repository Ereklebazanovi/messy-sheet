import { useEffect, useRef, useState } from "react";
import type { Target } from "../shared/api";
import { identity, toWriting, type Comparison } from "./compare";
import { count } from "./text";
import type { Source } from "./useComparison";

const MAX_LISTED = 500;
const TARGET_KEY = "target";

function loadTarget(): Target {
  try {
    const saved = JSON.parse(localStorage.getItem(TARGET_KEY) ?? "null") as Target | null;
    if (saved?.collection && saved.database) return saved;
  } catch {
    // A damaged value is the same as none
  }
  return { database: "(default)", collection: "" };
}

export function Changes(props: {
  source: Source | null;
  comparison: Comparison | null;
  problem: string;
  leftOut: number;
  onSource: (source: Source | null) => void;
  onKey: (key: string) => void;
}) {
  const { source, comparison, problem, leftOut, onSource, onKey } = props;
  const picker = useRef<HTMLInputElement>(null);
  const [project, setProject] = useState<string | null>(null);
  const [target, setTarget] = useState(loadTarget);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => void window.desktop.project().then(setProject), []);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setMessage(null);
    try {
      await action();
    } finally {
      setBusy("");
    }
  }

  const chooseKey = () =>
    run("Saving the key", async () => {
      const answer = await window.desktop.chooseKey();
      if (answer && "project" in answer) {
        setProject(answer.project);
        setMessage({ text: "The key is encrypted on this computer. You can delete the file that you downloaded.", bad: false });
      } else if (answer) setMessage({ text: answer.problem, bad: true });
    });

  const forgetKey = () =>
    run("Removing the key", async () => {
      await window.desktop.forgetKey();
      setProject(null);
      if (source?.kind === "database") onSource(null);
    });

  async function read(place: Target): Promise<boolean> {
    const records = await window.desktop.readRecords(place);
    if (Array.isArray(records)) onSource({ kind: "database", target: place, records });
    else setMessage({ text: records.problem, bad: true });
    return Array.isArray(records);
  }

  const compareWithDatabase = () =>
    run("Reading the database", async () => {
      const place = { database: target.database.trim() || "(default)", collection: target.collection.trim() };
      if (await read(place)) localStorage.setItem(TARGET_KEY, JSON.stringify(place));
      else onSource(null);
    });

  const write = (use: { create: boolean; update: boolean }) =>
    run("Writing", async () => {
      if (!comparison || source?.kind !== "database") return;
      const result = await window.desktop.writeRecords(toWriting(comparison, use));
      if (!result) return;
      if ("changed" in result) {
        onSource({ ...source, records: result.changed });
        const text = "The database was changed after the comparison, so nothing was written. Check the new comparison.";
        return setMessage({ text, bad: true });
      }
      const saved = result.backup ? ` The backup "${result.backup}" is in Documents, in "Messy Sheet backups".` : "";
      const text = `${count(result.written, "record")} written.${saved}`;
      const failed = "problem" in result;
      // The result is what the database says now, not what we hoped to write
      await read(source.target);
      setMessage({ text: failed ? `${result.problem} ${text}` : text, bad: failed });
    });

  return (
    <>
      <p className="hint">See what this file would change before anything is written.</p>
      <input
        ref={picker}
        id="compare-file"
        type="file"
        hidden
        accept=".xlsx,.xlsm,.csv,.tsv,.txt"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          void run("Reading the file", async () =>
            onSource({ kind: "file", name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }),
          );
        }}
      />
      <button type="button" className="wide" disabled={busy !== ""} onClick={() => picker.current?.click()}>
        Compare with another file
      </button>
      {project === null ? (
        <>
          <button type="button" className="wide" disabled={busy !== ""} onClick={() => void chooseKey()}>
            Connect to Firestore
          </button>
          <p className="hint">It asks for a service account key of your project. The key is encrypted and stays on this computer.</p>
        </>
      ) : (
        <form
          className="database"
          onSubmit={(event) => {
            event.preventDefault();
            void compareWithDatabase();
          }}
        >
          <div className="line">
            <b>{project}</b>
            <button type="button" className="quiet" disabled={busy !== ""} onClick={() => void forgetKey()}>Forget the key</button>
          </div>
          <label>
            Collection
            <input
              type="text"
              placeholder="products"
              spellCheck={false}
              value={target.collection}
              onChange={(event) => setTarget({ ...target, collection: event.target.value })}
            />
          </label>
          <label>
            Database
            <input
              type="text"
              spellCheck={false}
              value={target.database}
              onChange={(event) => setTarget({ ...target, database: event.target.value })}
            />
          </label>
          <button type="submit" className="wide" disabled={busy !== "" || !target.collection.trim()}>
            Compare with Firestore
          </button>
        </form>
      )}
      <div role="status">
        {busy && <p className="hint">{busy}</p>}
        {message && <p className={message.bad ? "warning" : "notice"}>{message.text}</p>}
      </div>
      {source && problem && <p className="warning" role="alert">{problem}</p>}
      {source && comparison && (
        <Result source={source} comparison={comparison} leftOut={leftOut} busy={busy !== ""} onKey={onKey} onWrite={write} />
      )}
    </>
  );
}

function Result(props: {
  source: Source;
  comparison: Comparison;
  leftOut: number;
  busy: boolean;
  onKey: (key: string) => void;
  onWrite: (use: { create: boolean; update: boolean }) => Promise<void>;
}) {
  const { source, comparison, leftOut, busy, onKey, onWrite } = props;
  const { key, create, update, unchanged, blocked, unknownFields } = comparison;
  const [use, setUse] = useState({ create: true, update: true });
  const place = source.kind === "file" ? source.name : source.target.collection;
  const chosen = (use.create ? create.length : 0) + (use.update ? update.length : 0);
  const entries = [
    ...blocked.map(({ row, reason }) => ({ kind: "blocked", row, text: reason })),
    ...update.map(({ row, changes }) => ({
      kind: "changed",
      row,
      text: changes.map(({ field, from, to }) => `${field}: ${from ?? "empty"} → ${to}`).join("\n"),
    })),
    ...create.map((row) => ({ kind: "new", row, text: "New" })),
  ];
  return (
    <section className="result" aria-label={`Compared with ${place}`}>
      <h2>Compared with {place}</h2>
      <p>
        {create.length} new, {update.length} changed, {unchanged} the same
        {blocked.length > 0 && `, ${blocked.length} to check`}
      </p>
      {source.kind === "database" && source.records.length === 0 && (
        <p className="warning">"{place}" has no records. If you expected some, check the name.</p>
      )}
      {unknownFields.length > 0 && (
        <p className="warning">
          No record has {unknownFields.map((name) => `"${name}"`).join(", ")}. If it has another name there, change the name in Columns.
        </p>
      )}
      {leftOut > 0 && <p className="hint">Left out: {count(leftOut, "row")} with problems.</p>}
      {source.kind === "database" && create.length + update.length > 0 && (
        <div className="write">
          <label>
            <input type="checkbox" checked={use.update} disabled={update.length === 0} onChange={(event) => setUse({ ...use, update: event.target.checked })} />
            Change {count(update.length, "record")}
          </label>
          <label>
            <input type="checkbox" checked={use.create} disabled={create.length === 0} onChange={(event) => setUse({ ...use, create: event.target.checked })} />
            Add {count(create.length, "new record")}
          </label>
          <button type="button" className="primary wide" disabled={busy || chosen === 0} onClick={() => void onWrite(use)}>
            Write {count(chosen, "record")} to Firestore
          </button>
        </div>
      )}
      <ol className="changes">
        {entries.slice(0, MAX_LISTED).map(({ kind, row, text }) => (
          <li key={identity(row[key])} className={kind}>
            <button type="button" onClick={() => onKey(identity(row[key]))}>
              <b>{String(row[key])}</b>
              <span>{text}</span>
            </button>
          </li>
        ))}
      </ol>
      {entries.length > MAX_LISTED && <p className="hint">The first {MAX_LISTED} of {entries.length} are listed.</p>}
    </section>
  );
}
