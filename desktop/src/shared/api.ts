/** What the window learns about the file it follows. `id` changes when another file is opened. */
export type FileUpdate =
  | { id: number; name: string; bytes: Uint8Array }
  | { id: number; name: string; problem: "missing" | "unreadable" | "too_large" };

/** Null when the user cancelled. "original" means they chose the file that must not be replaced. */
export type SaveResult = { name: string } | { problem: "original" | "failed" } | null;

/** Everything the window may ask the computer to do. It has no other access to files. */
export interface DesktopApi {
  /** Reads the file now and again after every change. False if this kind of file is not supported. */
  follow(file: File): Promise<boolean>;
  onUpdate(listener: (update: FileUpdate) => void): () => void;
  /** Opens the followed file in its own program, usually Excel. */
  openOutside(): Promise<void>;
  /** Asks where to save and writes the file there. */
  save(suggestedName: string, bytes: Uint8Array): Promise<SaveResult>;
}

declare global {
  interface Window {
    desktop: DesktopApi;
  }
}
