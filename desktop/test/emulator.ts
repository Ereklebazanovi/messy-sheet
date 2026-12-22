import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Connection } from "../src/main/firestore";

const FOLDER = path.join(homedir(), ".cache/firebase/emulators");

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Starts the Firestore emulator of Google, so the tests talk to the real thing and never to a real database. */
export async function startEmulator() {
  const jars = (await readdir(FOLDER).catch(() => [])).filter((name) => /^cloud-firestore-emulator-.*\.jar$/.test(name));
  const jar = jars.sort().at(-1);
  if (!jar) throw new Error("Download the emulator first: npx firebase-tools setup:emulators:firestore (it needs Java)");
  const host = `127.0.0.1:${await freePort()}`;
  const args = ["-jar", path.join(FOLDER, jar), "--host", "127.0.0.1", "--port", host.split(":")[1] ?? ""];
  const emulator = spawn("java", args, { stdio: "ignore" });
  for (let attempt = 0; ; attempt++) {
    const isReady = await fetch(`http://${host}/`).then((answer) => answer.ok, () => false);
    if (isReady) break;
    if (attempt > 150 || emulator.exitCode !== null) throw new Error("The Firestore emulator did not start");
    await wait(200);
  }
  const connection: Connection = { address: `http://${host}`, project: "demo-shop", token: async () => "owner", request: fetch };
  return { host, connection, stop: () => emulator.kill() };
}
