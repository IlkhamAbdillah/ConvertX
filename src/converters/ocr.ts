import { execFile as execFileOriginal } from "node:child_process";
import { readFile, rename, rm } from "node:fs/promises";

import { ExecFileFn } from "./types";

// OCR for PDFs whose text is only an image (scans, screenshots, broken fonts). Ported from the
// `pdf2md` engine (github.com/IlkhamAbdillah/pdf2md): OCR only the pages without text, read the result with
// MarkItDown, and when the existing text layer turns out to be garbage ("(cid:N)" from a broken
// font encoding) OCR every page instead.

export const properties = {
  from: {
    document: ["pdf"],
  },
  to: {
    // md: the text as Markdown; pdf: the same PDF with a searchable, copyable text layer
    document: ["md", "pdf"],
  },
};

/** Tesseract languages, joined with "+". Needs the matching tesseract-ocr-<lang> packages. */
export const ocrLanguages = () => process.env.OCR_LANGUAGES || "ind+eng+jpn";

/** Text MarkItDown produces for characters it cannot map: the text layer is unusable. */
const BROKEN_TEXT = "(cid:";

const run = (execFile: ExecFileFn, cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    execFile(cmd, args, (error, stdout, stderr) => {
      if (error) {
        if (stderr) console.error(`stderr: ${stderr}`);
        reject(`error: ${error}`);
        return;
      }
      if (stdout) console.log(`stdout: ${stdout}`);
      if (stderr) console.error(`stderr: ${stderr}`);
      resolve();
    });
  });

const ocrArgs = (mode: "--skip-text" | "--force-ocr", input: string, output: string) => [
  "-l",
  ocrLanguages(),
  mode,
  // plain PDF: no PDF/A conversion through Ghostscript, which is slower and can alter the file
  "--output-type",
  "pdf",
  "--quiet",
  input,
  output,
];

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  execFile: ExecFileFn = execFileOriginal,
): Promise<string> {
  const toPdf = convertTo === "pdf";
  // temporary files next to the target; their names never look like an output of targetPath
  const ocrPdf = `${targetPath}.ocr-tmp.pdf`;
  const mdPath = toPdf ? `${targetPath}.ocr-tmp.md` : targetPath;

  try {
    await run(execFile, "ocrmypdf", ocrArgs("--skip-text", filePath, ocrPdf));
    await run(execFile, "markitdown", [ocrPdf, "-o", mdPath]);

    let fullOcr = false;
    if ((await readFile(mdPath, "utf8")).includes(BROKEN_TEXT)) {
      console.log("Text layer unusable, running full-page OCR");
      fullOcr = true;
      await run(execFile, "ocrmypdf", ocrArgs("--force-ocr", filePath, ocrPdf));
      await run(execFile, "markitdown", [ocrPdf, "-o", mdPath]);
    }

    if (toPdf) {
      await rename(ocrPdf, targetPath);
    }
    return fullOcr ? "Done: full-page OCR (the PDF's own text was unreadable)" : "Done";
  } finally {
    await rm(ocrPdf, { force: true });
    if (toPdf) await rm(mdPath, { force: true });
  }
}
