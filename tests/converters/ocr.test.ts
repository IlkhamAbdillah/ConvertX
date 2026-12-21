import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { convert, ocrLanguages, properties } from "../../src/converters/ocr";
import type { ExecFileFn } from "../../src/converters/types";
import { captureConsole } from "./helpers/converters";

const root = mkdtempSync(join(tmpdir(), "convertx-ocr-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
let dir: string;
let output: ReturnType<typeof captureConsole>;

beforeEach(() => {
  dir = join(root, `case-${n++}`);
  mkdirSync(dir, { recursive: true });
  output = captureConsole();
  delete process.env.OCR_LANGUAGES;
});

afterEach(() => {
  output.restore();
});

type Call = { cmd: string; args: string[] };

/**
 * Plays ocrmypdf and markitdown: ocrmypdf writes its output PDF (last argument), markitdown writes
 * the next Markdown text from `markdown` to the -o path. `fail` makes the n-th call fail.
 */
function fakeTools({ markdown = ["# Text"], fail }: { markdown?: string[]; fail?: number } = {}) {
  const calls: Call[] = [];
  const texts = [...markdown];
  const execFile: ExecFileFn = (cmd, args, callback) => {
    calls.push({ cmd, args });
    if (fail === calls.length) {
      callback(new Error(`${cmd} broke`), "", "trace");
      return;
    }
    if (cmd === "ocrmypdf") writeFileSync(args.at(-1)!, `%PDF ocr (${args[2]})`);
    if (cmd === "markitdown") writeFileSync(args[2]!, texts.shift() ?? "");
    callback(null, "", "");
  };
  return { execFile, calls };
}

describe("properties", () => {
  test("reads PDFs and writes Markdown or a searchable PDF", () => {
    expect(properties).toEqual({ from: { document: ["pdf"] }, to: { document: ["md", "pdf"] } });
  });
});

describe("ocrLanguages", () => {
  test("defaults to Indonesian, English and Japanese", () => {
    expect(ocrLanguages()).toBe("ind+eng+jpn");
  });

  test("can be changed with OCR_LANGUAGES", () => {
    process.env.OCR_LANGUAGES = "eng";
    expect(ocrLanguages()).toBe("eng");
  });
});

describe("convert to Markdown", () => {
  test("OCRs only pages without text, then reads the result with MarkItDown", async () => {
    const { execFile, calls } = fakeTools({ markdown: ["# Hasil OCR"] });
    const target = join(dir, "scan.md");

    expect(await convert("in/scan.pdf", "pdf", "markdown", target, undefined, execFile)).toBe(
      "Done",
    );

    expect(calls).toEqual([
      {
        cmd: "ocrmypdf",
        args: [
          "-l",
          "ind+eng+jpn",
          "--skip-text",
          "--output-type",
          "pdf",
          "--quiet",
          "in/scan.pdf",
          `${target}.ocr-tmp.pdf`,
        ],
      },
      { cmd: "markitdown", args: [`${target}.ocr-tmp.pdf`, "-o", target] },
    ]);
    expect(readFileSync(target, "utf8")).toBe("# Hasil OCR");
    // the temporary PDF is gone, only the target is left
    expect(readdirSync(dir)).toEqual(["scan.md"]);
  });

  test("OCRs every page when the text layer is broken (cid codes)", async () => {
    const { execFile, calls } = fakeTools({ markdown: ["(cid:12)(cid:7)", "# Teks asli"] });
    const target = join(dir, "broken.md");

    expect(await convert("in/broken.pdf", "pdf", "markdown", target, undefined, execFile)).toBe(
      "Done: full-page OCR (the PDF's own text was unreadable)",
    );

    expect(calls.map((c) => (c.cmd === "ocrmypdf" ? `ocrmypdf ${c.args[2]}` : c.cmd))).toEqual([
      "ocrmypdf --skip-text",
      "markitdown",
      "ocrmypdf --force-ocr",
      "markitdown",
    ]);
    expect(readFileSync(target, "utf8")).toBe("# Teks asli");
    expect(readdirSync(dir)).toEqual(["broken.md"]);
  });

  test("rejects and cleans up when ocrmypdf fails", async () => {
    const { execFile, calls } = fakeTools({ fail: 1 });
    const target = join(dir, "bad.md");

    await expect(
      convert("in/bad.pdf", "pdf", "markdown", target, undefined, execFile),
    ).rejects.toMatch(/error: Error: ocrmypdf broke/);
    expect(calls).toHaveLength(1);
    expect(output.errors).toEqual(["stderr: trace"]);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("rejects when markitdown fails", async () => {
    const { execFile } = fakeTools({ fail: 2 });

    await expect(
      convert("in/bad.pdf", "pdf", "markdown", join(dir, "bad.md"), undefined, execFile),
    ).rejects.toMatch(/markitdown broke/);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("uses the configured languages", async () => {
    process.env.OCR_LANGUAGES = "jpn";
    const { execFile, calls } = fakeTools();

    await convert("in/a.pdf", "pdf", "markdown", join(dir, "a.md"), undefined, execFile);

    expect(calls[0]?.args.slice(0, 2)).toEqual(["-l", "jpn"]);
  });
});

describe("convert to a searchable PDF", () => {
  test("keeps the OCR'd PDF as the target and removes the Markdown it read", async () => {
    const { execFile, calls } = fakeTools();
    const target = join(dir, "scan.pdf");

    expect(await convert("in/scan.pdf", "pdf", "pdf", target, undefined, execFile)).toBe("Done");

    expect(calls[1]).toEqual({
      cmd: "markitdown",
      args: [`${target}.ocr-tmp.pdf`, "-o", `${target}.ocr-tmp.md`],
    });
    expect(readFileSync(target, "utf8")).toBe("%PDF ocr (--skip-text)");
    expect(readdirSync(dir)).toEqual(["scan.pdf"]);
  });

  test("falls back to full-page OCR for a broken text layer too", async () => {
    const { execFile } = fakeTools({ markdown: ["(cid:3)", "ok"] });
    const target = join(dir, "broken.pdf");

    await convert("in/broken.pdf", "pdf", "pdf", target, undefined, execFile);

    expect(readFileSync(target, "utf8")).toBe("%PDF ocr (--force-ocr)");
    expect(existsSync(`${target}.ocr-tmp.md`)).toBe(false);
  });
});
