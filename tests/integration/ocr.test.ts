import { afterAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { convert } from "../../src/converters/ocr";

// scan.pdf is a picture of three lines of text (Indonesian, English, Japanese) without any text
// layer, like a scanned page. Needs ocrmypdf, tesseract (ind, eng, jpn) and markitdown: run in the
// test image (bun run test:integration:run).
const scan = join(import.meta.dir, "ocr", "scan.pdf");
const out = mkdtempSync(join(tmpdir(), "convertx-ocr-it-"));
afterAll(() => {
  rmSync(out, { recursive: true, force: true });
});

/**
 * The words of a text, whatever layout MarkItDown chose: it sometimes turns OCR'd lines into a
 * Markdown table ("| Halo | Dunia |"), so table syntax is dropped too.
 */
const words = (text: string) =>
  text
    .replace(/[|]/g, " ")
    .replace(/^[\s-]+$/gm, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");

/**
 * Tesseract reads Japanese reliably but sometimes puts a character in the wrong place, so only
 * check that every character came through.
 */
const hasAllCharacters = (text: string, expected: string) =>
  [...expected].every((char) => text.includes(char));

test("the fixture really has no text layer", () => {
  expect(execFileSync("pdftotext", [scan, "-"], { encoding: "utf8" }).trim()).toBe("");
});

test("reads the text of an image-only PDF into Markdown", async () => {
  const target = join(out, "scan.md");
  expect(await convert(scan, "pdf", "markdown", target)).toStartWith("Done");

  const md = readFileSync(target, "utf8");
  expect(words(md)).toContain("Halo Dunia dari ConvertX");
  expect(words(md)).toContain("Teks ini hanya berupa gambar");
  expect(hasAllCharacters(md, "こんにちは世界")).toBe(true);
}, 120000);

test("makes the PDF searchable", async () => {
  const target = join(out, "scan.pdf");
  expect(await convert(scan, "pdf", "pdf", target)).toStartWith("Done");

  const text = execFileSync("pdftotext", [target, "-"], { encoding: "utf8" });
  expect(words(text)).toContain("Halo Dunia dari ConvertX");
  expect(hasAllCharacters(text, "こんにちは世界")).toBe(true);
}, 120000);
