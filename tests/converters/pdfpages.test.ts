import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { getPossibleTargets } from "../../src/converters/main";
import { convert, pageDpi, properties } from "../../src/converters/pdfpages";
import type { ExecFileFn } from "../../src/converters/types";
import { captureConsole } from "./helpers/converters";

const root = mkdtempSync(join(tmpdir(), "convertx-pdfpages-"));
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
  delete process.env.PDF_PAGE_DPI;
});

afterEach(() => {
  output.restore();
});

/** Plays pdftoppm: writes one file per page under the prefix, zero-padded like pdftoppm. */
function fakePdftoppm(pages: number, ext = "png", fail = false) {
  const calls: string[][] = [];
  const execFile: ExecFileFn = (_cmd, args, callback) => {
    calls.push(args);
    if (fail) {
      callback(new Error("Syntax Error"), "", "broken pdf");
      return;
    }
    const prefix = args.at(-1)!;
    const width = String(pages).length;
    for (let i = 1; i <= pages; i++) {
      writeFileSync(`${prefix}-${String(i).padStart(width, "0")}.${ext}`, `page ${i}`);
    }
    callback(null, "", "");
  };
  return { execFile, calls };
}

test("properties: PDF to PNG, JPEG, TIFF", () => {
  expect(properties).toEqual({
    from: { images: ["pdf"] },
    to: { images: ["png", "jpeg", "tiff"] },
  });
});

test("is offered first for PDF to PNG, ahead of the single-page converters", () => {
  const withPng = Object.entries(getPossibleTargets("pdf"))
    .filter(([, targets]) => targets.includes("png"))
    .map(([name]) => name);
  expect(withPng[0]).toBe("pdfpages");
});

test("150 dpi unless PDF_PAGE_DPI says otherwise", () => {
  expect(pageDpi()).toBe(150);
  process.env.PDF_PAGE_DPI = "300";
  expect(pageDpi()).toBe(300);
});

describe("convert", () => {
  test("writes every page as name-1, name-2, ... in page order", async () => {
    const { execFile, calls } = fakePdftoppm(12);
    const target = join(dir, "doc.png");

    expect(await convert("in/doc.pdf", "pdf", "png", target, undefined, execFile)).toBe(
      "Done: 12 halaman",
    );

    expect(calls[0]).toEqual(["-png", "-r", "150", "in/doc.pdf", join(`${target}.pages`, "p")]);
    const files = readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    expect(files).toEqual(Array.from({ length: 12 }, (_, i) => `doc-${i + 1}.png`));
    expect(readFileSync(join(dir, "doc-10.png"), "utf8")).toBe("page 10");
  });

  test("a one-page PDF keeps the plain name", async () => {
    const { execFile } = fakePdftoppm(1);
    const target = join(dir, "one.png");

    expect(await convert("in/one.pdf", "pdf", "png", target, undefined, execFile)).toBe("Done");
    expect(readdirSync(dir)).toEqual(["one.png"]);
  });

  test("JPEG pages get the target's extension, not pdftoppm's", async () => {
    const { execFile, calls } = fakePdftoppm(2, "jpg");
    const target = join(dir, "doc.jpg");

    await convert("in/doc.pdf", "pdf", "jpeg", target, undefined, execFile);

    expect(calls[0]?.[0]).toBe("-jpeg");
    expect(readdirSync(dir).sort()).toEqual(["doc-1.jpg", "doc-2.jpg"]);
  });

  test("rejects and leaves nothing when pdftoppm fails", async () => {
    const { execFile } = fakePdftoppm(0, "png", true);

    await expect(
      convert("in/bad.pdf", "pdf", "png", join(dir, "bad.png"), undefined, execFile),
    ).rejects.toMatch(/^error: Error: Syntax Error/);
    expect(output.errors).toEqual(["stderr: broken pdf"]);
    expect(readdirSync(dir)).toEqual([]);
  });
});
