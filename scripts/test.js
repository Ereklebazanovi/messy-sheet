// Runs Vitest from the real path of this folder. A VS Code terminal on Windows can start in "d:\"
// instead of "D:\": Vitest then loads itself twice and every test fails.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

const cwd = realpathSync.native(".");
const args = ["node_modules/vitest/vitest.mjs", "run", ...process.argv.slice(2)];
process.exitCode = spawnSync(process.execPath, args, { cwd, stdio: "inherit" }).status ?? 1;
