import { useEffect, useMemo, useState } from "react";
import type { DatabaseRecord, Target } from "../shared/api";
import { compare, toExisting, type Comparison, type Existing } from "./compare";
import type { Field } from "./fields";
import { NO_CORRECTIONS, readFile, type Reading } from "./reading";

export type Source =
  | { kind: "file"; name: string; bytes: Uint8Array }
  | { kind: "database"; target: Target; records: DatabaseRecord[] };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Compares again whenever the file, the fields or the other side changes. */
export function useComparison(source: Source | null, reading: Reading | null, fields: Field[]) {
  const [existing, setExisting] = useState<Existing | { problem: string } | null>(null);
  useEffect(() => {
    let current = true;
    setExisting(null);
    if (source?.kind === "database") setExisting({ records: source.records, unclear: new Set() });
    if (source?.kind === "file") {
      readFile(source.bytes, fields, NO_CORRECTIONS, {})
        .then((other) => toExisting(other, fields))
        .catch((error: unknown) => ({ problem: messageOf(error) }))
        .then((next) => current && setExisting(next));
    }
    return () => {
      current = false;
    };
  }, [source, fields]);

  return useMemo((): { comparison: Comparison | null; problem: string } => {
    if (!existing || !reading) return { comparison: null, problem: "" };
    if ("problem" in existing) return { comparison: null, problem: existing.problem };
    try {
      return { comparison: compare(fields, reading.result.rows, existing), problem: "" };
    } catch (error) {
      return { comparison: null, problem: messageOf(error) };
    }
  }, [existing, reading, fields]);
}
