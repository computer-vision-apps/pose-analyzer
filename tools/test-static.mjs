// Run the browser suite against the built static site on any shell.
// The one skipped test needs the optional Python API on port 8070. Extra arguments go to Playwright.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const args = [cli, "test", "--grep-invert", "health, owner-scoped API", ...process.argv.slice(2)];
const result = spawnSync(process.execPath, args, { stdio: "inherit", env: { ...process.env, POSE_STATIC: "1" } });
process.exit(result.status ?? 1);
