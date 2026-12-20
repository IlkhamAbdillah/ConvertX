// Loaded before every test file (see bunfig.toml).
import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const testRoot = mkdtempSync(join(tmpdir(), "convertx-tests-"));
process.env.CONVERTX_TEST_ROOT = testRoot;

// Settings from the developer's shell or a .env file (which Bun loads automatically) must not
// change what the tests see, and must never point the tests at the real output folders.
// src/helpers/env.ts reads them once at import.
process.env.CONVERT_OUTPUT_DIR = join(testRoot, "convert");
process.env.DOWNLOAD_OUTPUT_DIR = join(testRoot, "downloads");
process.env.WORK_DIR = join(testRoot, "work");
delete process.env.MAX_CONVERT_PROCESS;

process.env.TZ = "UTC";

// a preload's afterAll runs once after all test files (and once per file with --isolate)
afterAll(() => {
  rmSync(testRoot, { recursive: true, force: true });
});
