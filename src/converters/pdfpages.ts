import { execFile as execFileOriginal } from "node:child_process";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";

import { ExecFileFn } from "./types";

// Every page of a PDF as an image (pdftoppm, from poppler). The image converters ahead of it in
// upstream's list only render the first page (Inkscape, vips); this one is registered first so a
// PDF to PNG/JPG/TIFF conversion gives all pages: name-1.png, name-2.png, ...

export const properties = {
  from: {
    images: ["pdf"],
  },
  to: {
    images: ["png", "jpeg", "tiff"],
  },
};

/** Resolution of the page images; 150 dpi makes an A4 page 1240 x 1754 pixels. */
export const pageDpi = () => Number(process.env.PDF_PAGE_DPI) || 150;

const FORMAT_FLAG: Record<string, string> = { png: "-png", jpeg: "-jpeg", tiff: "-tiff" };

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  execFile: ExecFileFn = execFileOriginal,
): Promise<string> {
  const flag = FORMAT_FLAG[convertTo];
  if (!flag) throw `error: pdfpages cannot write ${convertTo}`;

  // pdftoppm names pages itself (p-1.png or p-01.png, .jpg, .tif): render into a folder of its own,
  // then give the pages the names ConvertX collects (target.png, or target-1.png, target-2.png, ...)
  const pagesDir = `${targetPath}.pages`;
  await mkdir(pagesDir, { recursive: true });
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        "pdftoppm",
        [flag, "-r", String(pageDpi()), filePath, path.join(pagesDir, "p")],
        (error, stdout, stderr) => {
          if (stdout) console.log(`stdout: ${stdout}`);
          if (stderr) console.error(`stderr: ${stderr}`);
          if (error) {
            reject(`error: ${error}`);
            return;
          }
          resolve();
        },
      );
    });

    const pages = (await readdir(pagesDir)).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    if (pages.length === 1) {
      await rename(path.join(pagesDir, pages[0]!), targetPath);
      return "Done";
    }
    const { dir, name, ext } = path.parse(targetPath);
    for (const [i, page] of pages.entries()) {
      await rename(path.join(pagesDir, page), path.join(dir, `${name}-${i + 1}${ext}`));
    }
    return pages.length ? `Done: ${pages.length} ${pages.length === 1 ? "page" : "pages"}` : "Done";
  } finally {
    await rm(pagesDir, { recursive: true, force: true });
  }
}
