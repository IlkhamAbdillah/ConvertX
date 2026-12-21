import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { convert, smartSettings } from "../../src/converters/smart";

// Runs in the test image (bun run test:integration:run). The scan has no text layer, so the engine
// must send its page to the vision model.
const scan = join(import.meta.dir, "ocr", "scan.pdf");

test("the engine and its Python packages are installed, and it sees the scan as visual", () => {
  const { python, script } = smartSettings();
  const out = execFileSync(python, [script, scan, "--dry-run"], { encoding: "utf8" });
  expect(out).toMatch(/page\s+1: VISION/);
});

// Needs a running Ollama with SMART_MODEL pulled, reachable from the container:
//   docker run --rm -t --network host -e SMART_IT=1 ... convertx:test bun test tests/integration/smart.test.ts
test.skipIf(!process.env.SMART_IT)(
  "converts the scan with the vision model",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "convertx-smart-it-"));
    try {
      const target = join(dir, "scan.md");
      const status = await convert(scan, "pdf", "markdown", target);
      console.log(status);
      expect(status).toContain("1 dari 1 halaman lewat vision");
      const md = readFileSync(target, "utf8");
      console.log(md);
      expect(md).toContain("Halo Dunia");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  600000,
);
