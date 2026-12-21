import { createHash } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import { categoryOf, renderedPreview } from "./categories";
import { getPossibleTargets, handleConvert, parseFileName } from "./converters/main";
import { WORK_DIR } from "./helpers/env";
import { normalizeFiletype } from "./helpers/normalizeFiletype";
import { compileLatex, RenderError, renderMarkdown, run, type Run } from "./render";

/** Converters used for previews, best first. */
const PDF_PREVIEWERS = [
  "libreoffice",
  "oxidocs",
  "calibre",
  "djvu",
  "xelatex",
  "pandoc",
  "inkscape",
];
const IMAGE_PREVIEWERS = [
  "vips",
  "libheif",
  "libjxl",
  "imagemagick",
  "graphicsmagick",
  "inkscape",
  "resvg",
];

export type PreviewPlan =
  /** made by a converter of the registry */
  | { kind: "pdf" | "image"; convertTo: string; converter: string }
  /** Markdown rendered by pandoc as a standalone HTML page (math as MathML) */
  | { kind: "html"; tool: "pandoc" }
  /** LaTeX compiled with latexmk + XeLaTeX; on failure the user sees the LaTeX errors */
  | { kind: "pdf"; tool: "latexmk" };

/**
 * How the server can show a file the browser cannot open by itself: documents become a PDF,
 * images a PNG. Undefined when no installed converter can do it (audio, video and most "other"
 * files: the UI then says there is no preview).
 */
export function previewPlan(fileName: string): PreviewPlan | undefined {
  switch (renderedPreview(fileName)) {
    case "markdown":
      return { kind: "html", tool: "pandoc" };
    case "latex":
      return { kind: "pdf", tool: "latexmk" };
  }
  const category = categoryOf(fileName);
  const plan =
    category === "dokumen"
      ? { kind: "pdf" as const, convertTo: "pdf", order: PDF_PREVIEWERS }
      : category === "gambar"
        ? { kind: "image" as const, convertTo: "png", order: IMAGE_PREVIEWERS }
        : undefined;
  if (!plan) return undefined;
  const targets = getPossibleTargets(parseFileName(fileName).filetype);
  const converter = plan.order.find((name) =>
    targets[name]?.some((t) => normalizeFiletype(t) === plan.convertTo),
  );
  return converter ? { kind: plan.kind, convertTo: plan.convertTo, converter } : undefined;
}

export type Preview = { kind: "pdf" | "image" | "html"; key: string; name: string };

/**
 * Converts files into previews and keeps the newest `limit` of them under dir/<key>/. The key is a
 * hash of the source path, size and modification time, so a changed file gets a new preview.
 * Requests for a preview that is being made share the same conversion.
 */
export class PreviewCache {
  private readonly ready = new Map<string, Preview>();
  private readonly pending = new Map<string, Promise<Preview>>();

  constructor(
    private readonly dir: string,
    private readonly limit = 60,
    private readonly convert: typeof handleConvert = handleConvert,
    private readonly exec: Run = run,
  ) {}

  /** Path of a finished preview, or undefined for an unknown or malformed key. */
  path(key: string): { path: string; name: string } | undefined {
    if (!/^[a-f0-9]{40}$/.test(key)) return undefined;
    const preview = this.ready.get(key);
    return preview && { path: join(this.dir, key, preview.name), name: preview.name };
  }

  async get(sourcePath: string, fileName: string): Promise<Preview> {
    const plan = previewPlan(fileName);
    if (!plan) throw new PreviewError("Pratinjau tidak tersedia untuk format ini");
    const info = await stat(sourcePath).catch(() => undefined);
    if (!info) throw new PreviewError("File tidak ditemukan");

    const key = createHash("sha1")
      .update(
        `${sourcePath}\0${info.size}\0${info.mtimeMs}\0${"tool" in plan ? plan.tool : plan.converter}`,
      )
      .digest("hex");
    const done = this.ready.get(key);
    if (done) return done;
    let running = this.pending.get(key);
    if (!running) {
      running = this.make(key, sourcePath, plan).finally(() => this.pending.delete(key));
      this.pending.set(key, running);
    }
    return running;
  }

  private async make(key: string, sourcePath: string, plan: PreviewPlan): Promise<Preview> {
    const outDir = join(this.dir, key);
    const workDir = join(this.dir, `${key}-work`);
    await rm(outDir, { recursive: true, force: true });
    if ("tool" in plan) {
      try {
        await mkdir(outDir, { recursive: true });
        await mkdir(workDir, { recursive: true });
        let name: string;
        if (plan.tool === "pandoc") {
          name = "preview.html";
          await renderMarkdown(sourcePath, join(outDir, name), this.exec);
        } else {
          name = "preview.pdf";
          await rename(await compileLatex(sourcePath, workDir, this.exec), join(outDir, name));
        }
        return await this.keep({ kind: plan.kind, key, name });
      } catch (error) {
        await rm(outDir, { recursive: true, force: true });
        throw error instanceof RenderError ? new PreviewError(error.message, 422) : error;
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    }
    const [result] = await this.convert({
      inputPaths: [sourcePath],
      outputDir: outDir,
      workDir: join(this.dir, `${key}-work`),
      convertTo: plan.convertTo,
      converterName: plan.converter,
    });
    await rm(join(this.dir, `${key}-work`), { recursive: true, force: true });
    const name = result?.outputs[0];
    if (!name) {
      await rm(outDir, { recursive: true, force: true });
      throw new PreviewError(`Pratinjau gagal dibuat (${plan.converter})`, 422);
    }
    return this.keep({ kind: plan.kind, key, name });
  }

  private async keep(preview: Preview): Promise<Preview> {
    this.ready.set(preview.key, preview);
    await this.prune();
    return preview;
  }

  private async prune() {
    for (const key of this.ready.keys()) {
      if (this.ready.size <= this.limit) break;
      this.ready.delete(key);
      await rm(join(this.dir, key), { recursive: true, force: true });
    }
  }
}

/** A preview that cannot be made; the message is for the user. */
export class PreviewError extends Error {
  /** 415: the format has no preview; 422: making it failed (e.g. a LaTeX error). */
  constructor(
    message: string,
    readonly status: 415 | 422 = 415,
  ) {
    super(message);
  }
}

export const previewCache = new PreviewCache(join(WORK_DIR, "previews"));
