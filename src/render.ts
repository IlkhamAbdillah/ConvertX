import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, parse, resolve } from "node:path";

// Markdown and LaTeX made to look the way the preview shows them, shared by the preview
// (src/preview.ts) and the "rendered" converter (src/converters/rendered.ts), so a converted PDF
// looks like the preview.

/** A render that failed; the message is for the user. */
export class RenderError extends Error {
  override name = "RenderError";
}

/** Runs a program (array of arguments, no shell); never throws for a failing exit code. */
export type Run = (
  command: string,
  args: string[],
  options: { cwd: string; timeout: number; env?: Record<string, string> },
) => Promise<{ ok: boolean; stderr: string }>;

export const run: Run = (command, args, options) =>
  new Promise((resolve) => {
    const env = { ...process.env, ...options.env };
    execFile(
      command,
      args,
      { ...options, env, maxBuffer: 16 * 1024 * 1024 },
      (error, _out, stderr) =>
        resolve({ ok: !error, stderr: String(stderr || (error ? error.message : "")) }),
    );
  });

/** Readable page for the rendered Markdown (shown on white, like the PDF previews). */
const MARKDOWN_STYLE = `<style>
html { background: #fff; }
body { max-width: 52rem; margin: 0 auto; padding: 2.5rem 2rem 4rem; color: #1f2937;
  font: 16px/1.65 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif; hyphens: none; }
h1, h2, h3, h4 { line-height: 1.25; margin: 1.6em 0 .6em; color: #111827; }
h1 { font-size: 2em; border-bottom: 1px solid #e5e7eb; padding-bottom: .3em; }
h2 { font-size: 1.5em; border-bottom: 1px solid #e5e7eb; padding-bottom: .25em; }
a { color: #2563eb; }
code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: .9em;
  background: #f3f4f6; padding: .1em .35em; border-radius: 4px; }
pre { background: #f3f4f6; padding: 1em; border-radius: 8px; overflow-x: auto; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; margin: 1em 0; display: block; overflow-x: auto; }
th, td { border: 1px solid #d1d5db; padding: .4em .8em; }
th { background: #f3f4f6; }
blockquote { margin: 1em 0; padding: 0 1em; color: #4b5563; border-left: 4px solid #93c5fd; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid #e5e7eb; }
@media print {
  /* paper is shorter than a scrolling page: tighter spacing, like a word processor */
  body { max-width: none; padding: 0; font-size: 11pt; line-height: 1.5; }
  h1, h2, h3, h4 { margin: 1.1em 0 .45em; }
  p, ul, ol, dl, pre, blockquote, table { margin-top: .5em; margin-bottom: .5em; }
  pre { padding: .6em .8em; }
  h1, h2, h3, h4 { break-after: avoid; }
  /* only small things stay whole: a code block, quote or table kept whole jumps to the next
     page and leaves the rest of this one empty; they break between lines/rows instead */
  tr, img, math[display="block"] { break-inside: avoid; }
  p, li, pre, blockquote { orphans: 3; widows: 3; }
  /* Chromium never splits a box that scrolls (overflow: auto) across pages */
  pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
  table { display: table; overflow: visible; }
  thead { display: table-header-group; }
  a { color: inherit; }
}
</style>`;

/**
 * GitHub Flavored Markdown (CommonMark), as GitHub and VS Code read it: in pandoc's own Markdown an
 * indented line inside a <div> becomes a code block, and pandoc's commonmark_x leaves task lists as
 * "[x]" text. GFM already has $math$, YAML front matter, tables, task lists and footnotes.
 */
const MARKDOWN_READER = "gfm+definition_lists+fenced_divs";

/** Token macros of pandoc's syntax highlighting (pandoc defines them only in standalone output). */
const HIGHLIGHT_TOKENS =
  `Alert Annotation Attribute BaseN BuiltIn Char Comment CommentVar Constant ControlFlow
  DataType DecVal Documentation Error Extension Float Function Import Information Keyword Normal
  Operator Other Preprocessor RegionMarker SpecialChar SpecialString String Variable
  VerbatimString Warning`
    .split(/\s+/)
    .map((t) => `\\providecommand{\\${t}Tok}[1]{#1}`)
    .join("\n");

/**
 * A LaTeX body without \documentclass (what "md → tex" and most snippets give) wrapped into a
 * document, with the packages and macros pandoc's body-only output expects.
 */
function latexWrapper(bodyPath: string): string {
  return String.raw`\documentclass[11pt]{article}
\usepackage{fontspec}
\usepackage{amsmath,amssymb}
\usepackage{graphicx,longtable,booktabs,array,calc,multirow}
\usepackage{fancyvrb,xcolor}
\usepackage[hidelinks]{hyperref}
\usepackage[margin=2.5cm]{geometry}
\providecommand{\tightlist}{\setlength{\itemsep}{0pt}\setlength{\parskip}{0pt}}
\providecommand{\pandocbounded}[1]{#1}
\providecommand{\passthrough}[1]{#1}
\makeatletter\@ifundefined{c@none}{\newcounter{none}}{}\makeatother
\providecommand{\st}[1]{#1}
\providecommand{\sout}[1]{#1}
\DefineVerbatimEnvironment{Highlighting}{Verbatim}{commandchars=\\\{\}}
\newenvironment{Shaded}{}{}
${HIGHLIGHT_TOKENS}
\begin{document}
\input{"${bodyPath}"}
\end{document}
`;
}

/**
 * The LaTeX errors of a log written with -file-line-error ("./doc.tex:12: Undefined control
 * sequence.") or the classic "! ..." form, each with its "l.12 ..." context line.
 */
export function latexErrors(log: string): string {
  const lines = log.split("\n");
  const found: string[] = [];
  for (const [i, line] of lines.entries()) {
    if (!/^(?:\S*:\d+: |! )/.test(line)) continue;
    found.push(line.trim().replace(/^.*\/([^/]+:\d+: )/, "$1"));
    const context = lines.slice(i + 1, i + 6).find((l) => /^l\.\d+/.test(l));
    if (context) found.push(context.trim());
    if (found.length >= 8) break;
  }
  return found.join("\n");
}

/**
 * Markdown as a standalone HTML page with MARKDOWN_STYLE (math as MathML), written to outPath.
 * Raw HTML in the Markdown is kept; the preview shows the page in a sandboxed iframe and the PDF
 * printer runs without JavaScript, file or network access.
 */
export async function renderMarkdown(sourcePath: string, outPath: string, exec: Run = run) {
  const { ok, stderr } = await exec(
    "pandoc",
    [
      // no file or network access while reading/writing (pandoc >= 2.15)
      "--sandbox",
      `--from=${MARKDOWN_READER}`,
      "--to=html5",
      "--standalone",
      "--mathml",
      `--metadata=pagetitle:${basename(sourcePath)}`,
      `--variable=header-includes:${MARKDOWN_STYLE}`,
      `--output=${outPath}`,
      "--",
      sourcePath,
    ],
    { cwd: dirname(outPath), timeout: 60_000 },
  );
  if (!ok || !(await Bun.file(outPath).exists())) {
    const reason = stderr.trim().split("\n").at(-1);
    throw new RenderError(`Markdown could not be rendered${reason ? `: ${reason}` : ""}`);
  }
}

/**
 * Compiles a LaTeX file with latexmk + XeLaTeX (no shell escape) into workDir and returns the
 * PDF's path there. A body without \\documentclass is compiled inside latexWrapper. On failure
 * the error lines of the log become the message.
 */
export async function compileLatex(
  sourcePath: string,
  workDir: string,
  exec: Run = run,
): Promise<string> {
  const source = await readFile(sourcePath, "utf8");
  let input = sourcePath;
  if (!/\\documentclass\b/.test(source)) {
    // fixed names: the user's file name may hold characters TeX treats specially (%, #, ~)
    const body = join(workDir, "body.tex");
    await Bun.write(body, source);
    input = join(workDir, "preview.tex");
    await Bun.write(input, latexWrapper(body));
  }
  const stem = parse(input).name;
  const { ok } = await exec(
    "latexmk",
    [
      "-xelatex",
      "-interaction=nonstopmode",
      "-halt-on-error",
      "-file-line-error",
      "-latexoption=-no-shell-escape",
      `-output-directory=${workDir}`,
      input,
    ],
    // relative \input and \includegraphics resolve next to the file
    // TeX wraps its log at 79 characters, which would cut file:line errors in two
    { cwd: dirname(sourcePath), timeout: 180_000, env: { max_print_line: "10000" } },
  );
  const pdf = join(workDir, `${stem}.pdf`);
  if (ok && (await Bun.file(pdf).exists())) return pdf;
  const log = await readFile(join(workDir, `${stem}.log`), "utf8").catch(() => "");
  // name the user's file, not the copy inside the wrapper
  const errors = latexErrors(log).replaceAll(/^body\.tex:/gm, `${basename(sourcePath)}:`);
  throw new RenderError(
    errors ? `LaTeX compilation failed:\n${errors}` : "LaTeX compilation failed (latexmk)",
  );
}

export const md2texDir = () => process.env.MD2TEX_DIR || resolve("engines/md2tex");

/**
 * Markdown as a standalone LaTeX document that looks like the preview. Two steps through the
 * preview's HTML, so raw HTML in the Markdown (<div style="text-align:center">, <h3>, page breaks)
 * is read as what it shows instead of being dropped; engines/md2tex/filter.lua and header.tex
 * carry the look over (fonts, headings, grey code boxes, grid tables, quotes).
 */
export async function markdownToLatex(
  sourcePath: string,
  outPath: string,
  workDir: string,
  exec: Run = run,
) {
  const dir = md2texDir();
  const html = join(workDir, "page.html");
  const first = await exec(
    "pandoc",
    [
      "--sandbox",
      `--from=${MARKDOWN_READER}`,
      "--to=html5",
      "--standalone",
      `--template=${join(dir, "mid.html")}`,
      "--mathjax",
      `--output=${html}`,
      "--",
      sourcePath,
    ],
    { cwd: workDir, timeout: 60_000 },
  );
  const second = first.ok
    ? await exec(
        "pandoc",
        [
          "--sandbox",
          "--from=html",
          "--to=latex",
          "--standalone",
          `--lua-filter=${join(dir, "filter.lua")}`,
          `--include-in-header=${join(dir, "header.tex")}`,
          "--variable=fontsize:11pt",
          `--output=${outPath}`,
          "--",
          html,
        ],
        { cwd: workDir, timeout: 60_000 },
      )
    : first;
  if (!second.ok || !(await Bun.file(outPath).exists())) {
    const reason = second.stderr.trim().split("\n").at(-1);
    throw new RenderError(`Markdown could not be converted to LaTeX${reason ? `: ${reason}` : ""}`);
  }
}

export const html2pdfEngine = () => process.env.HTML2PDF_ENGINE || resolve("engines/html2pdf.py");

/**
 * Prints an HTML file to an A4 PDF with Chromium (Qt WebEngine, engines/html2pdf.py), the way a
 * browser shows it.
 */
export async function printHtml(htmlPath: string, pdfPath: string, exec: Run = run) {
  const { ok, stderr } = await exec("python3", [html2pdfEngine(), htmlPath, pdfPath], {
    cwd: dirname(pdfPath),
    timeout: 150_000,
  });
  if (!ok || !(await Bun.file(pdfPath).exists())) {
    const reason = stderr.match(/^ERROR (.+)$/m)?.[1];
    throw new RenderError(`PDF printing failed${reason ? `: ${reason}` : ""}`);
  }
}
