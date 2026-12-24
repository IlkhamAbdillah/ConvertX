import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isWordHtml, printWordHtml } from "../../src/converters/wordHtml";
import type { Run } from "../../src/render";
import { captureConsole } from "./helpers/converters";

const root = mkdtempSync(join(tmpdir(), "convertx-wordhtml-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
let dir: string;
beforeEach(() => {
  dir = join(root, `case-${n++}`);
  mkdirSync(join(dir, "out"), { recursive: true });
});

const WORD_HTML = `<html xmlns:v="urn:schemas-microsoft-com:vml"
xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta name=ProgId content=Word.Document>
<style>@page WordSection1 {size:595.3pt 841.9pt; margin:70.9pt;}</style>
</head><body><div class=WordSection1><p>Hello</p></div></body></html>`;

function file(name: string, content: string | Buffer) {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

/** Plays html2pdf.py: writes the PDF, or fails. */
function fakePrinter({ fail = false } = {}) {
  const calls: { command: string; args: string[]; page: string }[] = [];
  const exec: Run = async (command, args) => {
    calls.push({ command, args, page: readFileSync(args[1]!, "utf8") });
    if (fail) return { ok: false, stderr: "ERROR timed out\n" };
    writeFileSync(args[2]!, "%PDF chromium");
    return { ok: true, stderr: "" };
  };
  return { calls, exec };
}

/** Plays LibreOffice: records the call and writes its own PDF. */
function fakeLibreOffice() {
  const calls: unknown[][] = [];
  const convert = (...args: unknown[]) => {
    calls.push(args);
    if (args[2] === "pdf") writeFileSync(String(args[3]), "%PDF libreoffice");
    return Promise.resolve("Done");
  };
  return { calls, convert };
}

describe("isWordHtml", () => {
  test("a web page saved by Word, even named .doc", async () => {
    expect(await isWordHtml(file("form.doc", WORD_HTML))).toBe(true);
  });

  test("recognised by the ProgId alone", async () => {
    const page = '<!DOCTYPE html><html><head><meta name="ProgId" content="Word.Document">';
    expect(await isWordHtml(file("a.htm", page))).toBe(true);
  });

  test("not a binary Word document", async () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    expect(await isWordHtml(file("real.doc", ole))).toBe(false);
  });

  test("not an ordinary web page", async () => {
    expect(await isWordHtml(file("a.html", "<html><body>Word.Document</body></html>"))).toBe(false);
  });

  test("not a missing file", async () => {
    expect(await isWordHtml(join(dir, "missing.doc"))).toBe(false);
  });
});

describe("printWordHtml", () => {
  test("prints Word HTML to PDF with Chromium, from a .html copy, and cleans up", async () => {
    const printer = fakePrinter();
    const lo = fakeLibreOffice();
    const target = join(dir, "out", "form.pdf");

    const status = await printWordHtml(lo.convert, printer.exec)(
      file("form.doc", WORD_HTML),
      "doc",
      "pdf",
      target,
    );

    expect(status).toBe("Done");
    expect(lo.calls).toHaveLength(0);
    expect(printer.calls).toHaveLength(1);
    expect(printer.calls[0]!.command).toBe("python3");
    expect(printer.calls[0]!.args[1]).toEndWith("form.pdf.wordhtml/page.html");
    expect(printer.calls[0]!.page).toBe(WORD_HTML);
    expect(printer.calls[0]!.args[2]).toBe(target);
    expect(readFileSync(target, "utf8")).toBe("%PDF chromium");
    expect(readdirSync(join(dir, "out"))).toEqual(["form.pdf"]);
  });

  test("other targets of Word HTML still go to LibreOffice", async () => {
    const printer = fakePrinter();
    const lo = fakeLibreOffice();
    const input = file("form.doc", WORD_HTML);
    const target = join(dir, "out", "form.docx");

    await printWordHtml(lo.convert, printer.exec)(input, "doc", "docx", target, {});

    expect(printer.calls).toHaveLength(0);
    expect(lo.calls).toEqual([[input, "doc", "docx", target, {}]]);
  });

  test("a binary .doc goes to LibreOffice", async () => {
    const printer = fakePrinter();
    const lo = fakeLibreOffice();
    const input = file("real.doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));

    await printWordHtml(lo.convert, printer.exec)(input, "doc", "pdf", join(dir, "out", "r.pdf"));

    expect(printer.calls).toHaveLength(0);
    expect(lo.calls).toHaveLength(1);
  });

  test("falls back to LibreOffice when Chromium fails", async () => {
    const output = captureConsole();
    try {
      const printer = fakePrinter({ fail: true });
      const lo = fakeLibreOffice();
      const target = join(dir, "out", "form.pdf");

      const status = await printWordHtml(lo.convert, printer.exec)(
        file("form.doc", WORD_HTML),
        "doc",
        "pdf",
        target,
      );

      expect(status).toBe("Done");
      expect(lo.calls).toHaveLength(1);
      expect(readFileSync(target, "utf8")).toBe("%PDF libreoffice");
      expect(readdirSync(join(dir, "out"))).toEqual(["form.pdf"]);
      expect(output.errors.join("\n")).toContain("PDF printing failed: timed out");
    } finally {
      output.restore();
    }
  });
});
