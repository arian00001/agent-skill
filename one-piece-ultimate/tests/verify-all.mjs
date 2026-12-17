import { spawnSync } from "node:child_process";

const result = spawnSync(process.execPath, ["--test", "--test-force-exit"], {
  cwd: process.cwd(),
  encoding: "utf8",
  env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "NODE_TEST_CONTEXT")),
  maxBuffer: 10 * 1024 * 1024,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) { console.error(`Verification could not start: ${result.error.message}`); process.exit(1); }
process.exit(result.status ?? 1);
