import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { ConverterError } from "../../src/converters/errors";
import { getPossibleTargets } from "../../src/converters/main";
import { convert, properties } from "../../src/converters/rendered";
import { html2pdfEngine, md2texDir, type Run } from "../../src/render";

const root = mkdtempSync(join(tmpdir(), "convertx-rendered-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
let dir: string;
beforeEach(() => {
  dir = join(root, `case-${n++}`);
  mkdirSync(dir, { recursive: true });
  delete process.env.HTML2PDF_ENGINE;
});
afterEach(() => {
  delete process.env.HTML2PDF_ENGINE;
});

const option = (args: string[], name: string) =>
  args.find((a) => a.startsWith(`--${name}=`) || a.startsWith(`-${name}=`))?.split("=")[1];

/** Plays pandoc, html2pdf.py and latexmk: writes what each would write. */
function fakeTools({ fail }: { fail?: "pandoc" | "python3" | "latexmk" } = {}) {
  const calls: { command: string; args: string[] }[] = [];
  const exec: Run = async (command, args) => {
    calls.push({ command, args });
    if (command === fail) {
      if (command === "latexmk") {
        const out = option(args, "output-directory")!;
        writeFileSync(
          join(out, `${basename(args.at(-1)!, ".tex")}.log`),
          "./bab.tex:4: Undefined control sequence.\nl.4 \\oops\n",
        );
      }
      return { ok: false, stderr: command === "python3" ? "ERROR timed out\n" : "boom\n" };
    }
    if (command === "pandoc") writeFileSync(option(args, "output")!, "<html></html>");
    if (command === "python3") writeFileSync(args[2]!, "%PDF");
    if (command === "latexmk") {
      const out = option(args, "output-directory")!;
      writeFileSync(join(out, `${basename(args.at(-1)!, ".tex")}.pdf`), "%PDF");
    }
    return { ok: true, stderr: "" };
  };
  return { calls, exec };
}

describe("rendered converter", () => {
  test("offers Markdown to PDF/HTML/LaTeX and LaTeX to PDF", () => {
    expect(getPossibleTargets("md").rendered).toEqual(["pdf", "html", "latex"]);
    expect(getPossibleTargets("tex").rendered).toEqual(["pdf"]);
    expect(properties.to.latex).not.toContain("html");
  });

  test("Markdown to PDF: the preview's HTML page, printed by html2pdf.py", async () => {
    const { calls, exec } = fakeTools();
    const source = join(dir, "catatan.md");
    writeFileSync(source, "# Hi");
    const target = join(dir, "catatan.pdf");

    expect(await convert(source, "markdown", "pdf", target, undefined, exec)).toBe("Done");

    expect(calls.map((c) => c.command)).toEqual(["pandoc", "python3"]);
    const pandoc = calls[0]!.args;
    expect(pandoc).toContain("--sandbox");
    expect(pandoc).toContain("--mathml");
    expect(pandoc.some((a) => a.startsWith("--variable=header-includes:<style>"))).toBe(true);
    expect(pandoc.slice(-2)).toEqual(["--", source]);
    const html = option(pandoc, "output")!;
    expect(calls[1]!.args).toEqual([html2pdfEngine(), html, target]);
    expect(await Bun.file(target).text()).toBe("%PDF");
    // the temporary page is gone
    expect(readdirSync(dir).sort()).toEqual(["catatan.md", "catatan.pdf"]);
  });

  test("the print engine path can be set by HTML2PDF_ENGINE", async () => {
    process.env.HTML2PDF_ENGINE = "/opt/h2p.py";
    const { calls, exec } = fakeTools();
    writeFileSync(join(dir, "a.md"), "x");
    await convert(join(dir, "a.md"), "markdown", "pdf", join(dir, "a.pdf"), undefined, exec);
    expect(calls[1]!.args[0]).toBe("/opt/h2p.py");
  });

  test("Markdown to HTML keeps the styled page", async () => {
    const { calls, exec } = fakeTools();
    writeFileSync(join(dir, "a.md"), "x");
    const target = join(dir, "a.html");
    await convert(join(dir, "a.md"), "markdown", "html", target, undefined, exec);
    expect(calls.map((c) => c.command)).toEqual(["pandoc"]);
    expect(option(calls[0]!.args, "output")).toBe(target);
    expect(existsSync(target)).toBe(true);
  });

  test("Markdown to LaTeX goes through the preview's HTML, styled by engines/md2tex", async () => {
    const { calls, exec } = fakeTools();
    const source = join(dir, "catatan.md");
    writeFileSync(source, "# Hi");
    const target = join(dir, "catatan.tex");
    await convert(source, "markdown", "latex", target, undefined, exec);

    expect(calls.map((c) => c.command)).toEqual(["pandoc", "pandoc"]);
    const [first, second] = calls.map((c) => c.args);
    expect(first).toContain("--sandbox");
    expect(first).toContain(`--template=${join(md2texDir(), "mid.html")}`);
    expect(first!.slice(-2)).toEqual(["--", source]);
    const html = option(first!, "output")!;
    expect(second).toContain("--sandbox");
    expect(second).toContain("--from=html");
    expect(second).toContain("--standalone");
    expect(second).toContain(`--lua-filter=${join(md2texDir(), "filter.lua")}`);
    expect(second).toContain(`--include-in-header=${join(md2texDir(), "header.tex")}`);
    expect(option(second!, "output")).toBe(target);
    expect(second!.slice(-2)).toEqual(["--", html]);
    expect(readdirSync(dir).sort()).toEqual(["catatan.md", "catatan.tex"]);
  });

  test("the md2tex files exist", () => {
    for (const name of ["mid.html", "filter.lua", "header.tex"]) {
      expect(existsSync(join(md2texDir(), name))).toBe(true);
    }
  });

  test("LaTeX to PDF is compiled like the preview", async () => {
    const { calls, exec } = fakeTools();
    const source = join(dir, "makalah.tex");
    writeFileSync(source, "\\documentclass{article}\\begin{document}x\\end{document}");
    const target = join(dir, "makalah.pdf");
    await convert(source, "latex", "pdf", target, undefined, exec);
    expect(calls[0]!.command).toBe("latexmk");
    expect(calls[0]!.args).toContain("-latexoption=-no-shell-escape");
    expect(await Bun.file(target).text()).toBe("%PDF");
    expect(readdirSync(dir).sort()).toEqual(["makalah.pdf", "makalah.tex"]);
  });

  test("a LaTeX error reaches the user as a ConverterError with the log lines", async () => {
    const { exec } = fakeTools({ fail: "latexmk" });
    writeFileSync(join(dir, "bab.tex"), "\\documentclass{article}");
    const result = convert(join(dir, "bab.tex"), "latex", "pdf", join(dir, "bab.pdf"), {}, exec);
    expect(result).rejects.toBeInstanceOf(ConverterError);
    expect(result).rejects.toThrow(
      "LaTeX compilation failed:\nbab.tex:4: Undefined control sequence.\nl.4 \\oops",
    );
    await result.catch(() => {});
    expect(readdirSync(dir)).toEqual(["bab.tex"]);
  });

  test("a failed print names the reason", async () => {
    const { exec } = fakeTools({ fail: "python3" });
    writeFileSync(join(dir, "a.md"), "x");
    expect(
      convert(join(dir, "a.md"), "markdown", "pdf", join(dir, "a.pdf"), undefined, exec),
    ).rejects.toThrow("PDF printing failed: timed out");
  });
});
