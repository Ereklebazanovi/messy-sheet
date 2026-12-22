/** What the window learns about the file it follows. `id` changes when another file is opened. */
export type FileUpdate =
  | { id: number; name: string; bytes: Uint8Array }
  | { id: number; name: string; problem: "missing" | "unreadable" | "too_large" };

/** Null when the user cancelled. "original" means they chose the file that must not be replaced. */
export type SaveResult = { name: string } | { problem: "original" | "failed" } | null;

/** A message for the user. */
export interface Problem {
  problem: string;
}

export type Value = string | number | boolean;

/** One document of a Firestore collection. */
export interface DatabaseRecord {
  id: string;
  values: Record<string, Value | null>;
  /** Fields with a type that a spreadsheet cannot hold, such as lists and timestamps. They are never written. */
  other: string[];
}

export interface Target {
  database: string;
  /** "products", or a path such as "shops/main/products". */
  collection: string;
}

export interface Writing {
  create: Record<string, Value>[];
  update: { id: string; values: Record<string, Value> }[];
}

/** Null when the user cancelled. With "changed" nothing was written, and the page gets the new records. */
export type WriteResult =
  | { written: number; backup: string }
  | { changed: DatabaseRecord[] }
  | (Problem & { written: number; backup: string | null })
  | null;

/** Everything the window may ask the computer to do. It has no other access to files or to the network. */
export interface DesktopApi {
  /** Reads the file now and again after every change. False if this kind of file is not supported. */
  follow(file: File): Promise<boolean>;
  onUpdate(listener: (update: FileUpdate) => void): () => void;
  /** Opens the followed file in its own program, usually Excel. */
  openOutside(): Promise<void>;
  /** Asks where to save and writes the file there. */
  save(suggestedName: string, bytes: Uint8Array): Promise<SaveResult>;

  /** The Google project of the saved key, or null without a key. The page never sees the key itself. */
  project(): Promise<string | null>;
  /** Asks for a service account key and keeps it encrypted. Null when the user cancelled. */
  chooseKey(): Promise<{ project: string } | Problem | null>;
  forgetKey(): Promise<void>;
  readRecords(target: Target): Promise<DatabaseRecord[] | Problem>;
  /** Asks the user, saves a backup and writes to the collection that was read last. */
  writeRecords(writing: Writing): Promise<WriteResult>;

  /** Tells the version of an update that is downloaded and waits for a restart. */
  onUpdateReady(listener: (version: string) => void): () => void;
  restartToUpdate(): Promise<void>;
}

declare global {
  interface Window {
    desktop: DesktopApi;
  }
}
