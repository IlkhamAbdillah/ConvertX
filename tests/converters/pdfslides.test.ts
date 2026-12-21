import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { getPossibleTargets } from "../../src/converters/main";
import { convert, properties, slidesEngine, summarize } from "../../src/converters/pdfslides";
import type { ExecFileFn } from "../../src/converters/types";
import { captureConsole } from "./helpers/converters";

const root = mkdtempSync(join(tmpdir(), "convertx-pdfslides-"));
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
  delete process.env.PDFSLIDES_ENGINE;
});

afterEach(() => {
  output.restore();
});

/** Plays engines/pdf2slides.py: fills its LibreOffice profile and writes the presentation. */
function fakeEngine({ stdout = "", fail = false } = {}) {
  const calls: { cmd: string; args: string[] }[] = [];
  const execFile: ExecFileFn = (cmd, args, callback) => {
    calls.push({ cmd, args });
    mkdirSync(args[3]!, { recursive: true });
    writeFileSync(join(args[3]!, "registrymodifications.xcu"), "");
    if (fail) {
      callback(new Error("Command failed"), "", "LibreOffice could not open the PDF");
      return;
    }
    writeFileSync(args[2]!, "PK slides");
    callback(null, stdout, "");
  };
  return { execFile, calls };
}

test("PDF to PPTX and ODP, offered for PDFs", () => {
  expect(properties).toEqual({ from: { document: ["pdf"] }, to: { document: ["pptx", "odp"] } });
  expect(getPossibleTargets("pdf").pdfslides).toEqual(["pptx", "odp"]);
});

test("the engine ships with ConvertX, PDFSLIDES_ENGINE can replace it", () => {
  expect(existsSync(slidesEngine())).toBe(true);
  process.env.PDFSLIDES_ENGINE = "/x/engine.py";
  expect(slidesEngine()).toBe("/x/engine.py");
});

test("runs the engine with a LibreOffice profile of its own, then removes the profile", async () => {
  const { execFile, calls } = fakeEngine();
  const target = join(dir, "slides.pptx");

  expect(await convert("/up/slides.pdf", "pdf", "pptx", target, undefined, execFile)).toBe("Done");

  expect(calls).toEqual([
    {
      cmd: "python3",
      args: [slidesEngine(), "/up/slides.pdf", target, `${target}.lo-profile`],
    },
  ]);
  expect(readdirSync(dir)).toEqual(["slides.pptx"]);
});

test("tells which fonts were embedded and which to install", async () => {
  const { execFile } = fakeEngine({
    stdout: "EMBEDDED Lato\nEMBEDDED Poppins SemiBold\nMISSING Gotham Rounded\n",
  });

  expect(await convert("/up/a.pdf", "pdf", "pptx", join(dir, "a.pptx"), undefined, execFile)).toBe(
    "Done: fonts embedded: Lato, Poppins SemiBold; fonts not installed, install them in Windows and convert again: Gotham Rounded",
  );
});

test("summarize ignores other output", () => {
  expect(summarize("convert /w/a.pdf\nsomething else\n")).toBe("");
});

test("rejects and cleans up when the engine fails", async () => {
  const { execFile } = fakeEngine({ fail: true });
  const target = join(dir, "bad.pptx");

  await expect(convert("/up/bad.pdf", "pdf", "pptx", target, undefined, execFile)).rejects.toMatch(
    /^error: Error: Command failed/,
  );
  expect(existsSync(`${target}.lo-profile`)).toBe(false);
  expect(output.errors).toEqual(["stderr: LibreOffice could not open the PDF"]);
});
