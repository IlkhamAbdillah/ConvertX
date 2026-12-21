import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { convert } from "../../src/converters/pdfslides";

// Needs LibreOffice Impress and python3-uno: run in the test image (bun run test:integration:run).

/** File names inside a .pptx/.odp (a zip); the image has Python but no unzip. */
const zipEntries = (file: string) =>
  execFileSync(
    "python3",
    ["-c", "import sys, zipfile; print(*zipfile.ZipFile(sys.argv[1]).namelist(), sep='\\n')", file],
    { encoding: "utf8" },
  );

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "convertx-pdfslides-it-"));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a scanned page becomes a slide with one picture", async () => {
  await withDir(async (dir) => {
    const target = join(dir, "scan.pptx");
    await convert(join(import.meta.dir, "ocr", "scan.pdf"), "pdf", "pptx", target);

    const entries = zipEntries(target);
    expect(entries.match(/ppt\/slides\/slide\d+\.xml/g)).toEqual(["ppt/slides/slide1.xml"]);
    expect(entries).toMatch(/ppt\/media\/image1\./);
  });
}, 120000);

// lato.pdf: text in Lato, a font the image has (fonts-lato) and Windows does not
test("embeds the fonts of the text in the PPTX", async () => {
  await withDir(async (dir) => {
    const target = join(dir, "lato.pptx");
    const status = await convert(
      join(import.meta.dir, "pdfslides", "lato.pdf"),
      "pdf",
      "pptx",
      target,
    );

    expect(status).toBe("Done: font di-embed: Lato");
    expect(zipEntries(target)).toMatch(/ppt\/fonts\/Font_\d+_Lato_Regular\.fntdata/);
  });
}, 120000);

test("embeds the fonts in ODP too", async () => {
  await withDir(async (dir) => {
    const target = join(dir, "lato.odp");
    const status = await convert(
      join(import.meta.dir, "pdfslides", "lato.pdf"),
      "pdf",
      "odp",
      target,
    );

    expect(status).toBe("Done: font di-embed: Lato");
    expect(zipEntries(target)).toMatch(/Fonts\/Font_Lato_\d+\.ttf/);
  });
}, 120000);
