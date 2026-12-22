// Downloads the Firestore emulator to the folder where the Firebase tools keep it. The whole tools are
// thousands of files, and the tests need only this one.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const NAME = "cloud-firestore-emulator-v1.21.0.jar";
const SHA256 = "c3d3680a89d946a90a027365ea14c26c6472a162bcf37f099bbb1ebd66d25e8e";
const folder = path.join(homedir(), ".cache/firebase/emulators");
const file = path.join(folder, NAME);
const isRight = (bytes) => createHash("sha256").update(bytes).digest("hex") === SHA256;

const existing = await readFile(file).catch(() => null);
if (existing && isRight(existing)) {
  console.log(`${NAME} is already here`);
} else {
  const response = await fetch(`https://storage.googleapis.com/firebase-preview-drop/emulator/${NAME}`);
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!isRight(bytes)) throw new Error("The downloaded file is not the expected one");
  await mkdir(folder, { recursive: true });
  await writeFile(file, bytes);
  console.log(`${NAME} is saved`);
}
