import { execFile as execFileOriginal } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";

import { ExecFileFn } from "./types";

// PDF to a presentation: LibreOffice opens the PDF with Impress' PDF import (one slide per page)
// and saves it as PowerPoint or ODP, with the fonts embedded (engines/pdf2slides.py drives
// LibreOffice through UNO, as "embed fonts" is a document setting the command line cannot set).
// Text stays editable as text boxes (one per line, at its place on the page), pictures stay
// pictures; a scanned page becomes a slide with one picture. A font is embedded only when its file
// is installed: compose.yaml mounts the Windows font folders for that.
// Upstream's libreoffice converter opens PDFs with Writer/Draw, which cannot save a presentation.

export const properties = {
  from: {
    document: ["pdf"],
  },
  to: {
    document: ["pptx", "odp"],
  },
};

export const slidesEngine = () =>
  process.env.PDFSLIDES_ENGINE || path.resolve("engines/pdf2slides.py");

/** Note for the job from the engine's EMBEDDED/MISSING lines. */
export function summarize(stdout: string): string {
  const fonts = (kind: string) =>
    [...stdout.matchAll(new RegExp(`^${kind} (.+)$`, "gm"))].map((m) => m[1]!.trim());
  const parts: string[] = [];
  const embedded = fonts("EMBEDDED");
  const missing = fonts("MISSING");
  if (embedded.length) parts.push(`fonts embedded: ${embedded.join(", ")}`);
  if (missing.length) {
    parts.push(
      `fonts not installed, install them in Windows and convert again: ${missing.join(", ")}`,
    );
  }
  return parts.join("; ");
}

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  execFile: ExecFileFn = execFileOriginal,
): Promise<string> {
  // a profile of its own: LibreOffice runs started at the same time would share and lock one
  const profile = `${targetPath}.lo-profile`;

  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        "python3",
        [slidesEngine(), filePath, targetPath, profile],
        (error, stdout, stderr) => {
          if (stdout) console.log(`stdout: ${stdout}`);
          if (stderr) console.error(`stderr: ${stderr}`);
          if (error) {
            reject(`error: ${error}`);
            return;
          }
          resolve(stdout);
        },
      );
    });
    const note = summarize(stdout);
    return note ? `Done: ${note}` : "Done";
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}
