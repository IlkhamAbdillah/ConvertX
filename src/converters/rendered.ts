import { mkdir, rename, rm } from "node:fs/promises";

import {
  compileLatex,
  markdownToLatex,
  printHtml,
  RenderError,
  renderMarkdown,
  run,
  type Run,
} from "../render";
import { ConverterError } from "./errors";

// Personal addition: Markdown and LaTeX converted the way the workspace preview shows them.
// Markdown is rendered by pandoc to the preview's HTML page (math as MathML), then printed to PDF
// by Chromium (engines/html2pdf.py); "html" keeps the styled page itself; "latex" is a document
// styled like that page (engines/md2tex), so its preview matches the Markdown one. LaTeX is
// compiled like the preview (XeLaTeX, a body without \documentclass is wrapped into a document).
// Pandoc's own Markdown to PDF and LaTeX use its plain LaTeX template, and LibreOffice reads
// Markdown as plain text.

export const properties = {
  from: {
    markdown: ["markdown"],
    latex: ["latex"],
  },
  to: {
    markdown: ["pdf", "html", "latex"],
    latex: ["pdf"],
  },
};

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  exec: Run = run,
): Promise<string> {
  const work = `${targetPath}.render`;
  await mkdir(work, { recursive: true });
  try {
    if (fileType === "latex") {
      await rename(await compileLatex(filePath, work, exec), targetPath);
    } else if (convertTo === "latex" || convertTo === "tex") {
      await markdownToLatex(filePath, targetPath, work, exec);
    } else if (convertTo === "html") {
      await renderMarkdown(filePath, targetPath, exec);
    } else {
      const html = `${work}/page.html`;
      await renderMarkdown(filePath, html, exec);
      await printHtml(html, targetPath, exec);
    }
    return "Done";
  } catch (error) {
    throw error instanceof RenderError ? new ConverterError(error.message) : error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
