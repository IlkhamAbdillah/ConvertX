import { copyFile, mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";

import { printHtml, RenderError, run, type Run } from "../render";

// Personal addition: ".doc" files that are really a web page saved by Microsoft Word (many web
// systems hand out forms this way). LibreOffice opens them as a web page: it ignores the paper size
// and margins in their CSS (`@page WordSection1 { size; margin }`) and spaces the lines differently,
// so a one-page letter in Word comes out as two pages on another paper layout. Chromium follows the
// CSS the way Word does, so their PDF (and the workspace preview, which is that PDF) is printed with
// it. Other targets (docx, odt, ...) still go through LibreOffice: Chromium only writes PDF.

type Convert = (
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
) => unknown;

/** How much of the file is read to recognise it; Word writes the markers in the first lines. */
const HEAD_BYTES = 8192;

/** True when the file is an HTML document saved by Microsoft Word, whatever its extension. */
export async function isWordHtml(filePath: string): Promise<boolean> {
  let head: string;
  try {
    const file = await open(filePath, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await file.read(buffer, 0, HEAD_BYTES, 0);
      head = buffer.toString("latin1", 0, bytesRead);
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
  return (
    /<html[\s>]/i.test(head) &&
    /urn:schemas-microsoft-com:office:word|content=["']?Word\.Document/i.test(head)
  );
}

/**
 * Wraps a converter (LibreOffice): Word HTML to PDF is printed by Chromium instead. When that
 * fails, the wrapped converter is used after all.
 */
export function printWordHtml(fallback: Convert, exec: Run = run): Convert {
  return async (filePath, fileType, convertTo, targetPath, options) => {
    if (convertTo !== "pdf" || !(await isWordHtml(filePath))) {
      return fallback(filePath, fileType, convertTo, targetPath, options);
    }
    const work = `${targetPath}.wordhtml`;
    await mkdir(work, { recursive: true });
    try {
      // Chromium decides by the extension that the file is a web page
      const page = join(work, "page.html");
      await copyFile(filePath, page);
      await printHtml(page, targetPath, exec);
      return "Done";
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      console.error(`Word HTML ${filePath}: ${error.message}; using LibreOffice instead`);
      await rm(targetPath, { force: true });
      return fallback(filePath, fileType, convertTo, targetPath, options);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  };
}
