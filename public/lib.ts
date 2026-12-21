// Pure helpers for the client, kept apart from the DOM code so they can be unit tested.

import { normalizeFiletype } from "../src/helpers/normalizeFiletype";

/** Targets per converter, as GET /api/targets returns them. */
export type TargetMap = Record<string, string[]>;

/** One target format offered for a file, with every converter ("engine") that can make it. */
export type TargetOption = {
  /** Normalized target name (normalizeFiletype), e.g. "jpeg" for both "jpg" and "jpeg". */
  key: string;
  /** Shown on the button. */
  label: string;
  /** In the server's priority order; the first is the default. target = what to send. */
  engines: { converter: string; target: string }[];
};

const TARGET_LABELS: Record<string, string> = { jpeg: "jpg", markdown: "md", latex: "tex" };

export const targetKey = (target: string) => normalizeFiletype(target);

/**
 * The targets of GET /api/targets merged by format: "docx" from Calibre and LibreOffice becomes one
 * option with two engines. Keeps the order in which formats first appear.
 */
export function targetOptions(map: TargetMap): TargetOption[] {
  const byKey = new Map<string, TargetOption>();
  for (const [converter, targets] of Object.entries(map)) {
    for (const target of targets) {
      const key = targetKey(target);
      let option = byKey.get(key);
      if (!option) {
        option = { key, label: TARGET_LABELS[key] ?? target, engines: [] };
        byKey.set(key, option);
      }
      if (!option.engines.some((e) => e.converter === converter)) {
        option.engines.push({ converter, target });
      }
    }
  }
  return [...byKey.values()];
}

/** Puts the preferred converters first in every option, keeping the server order otherwise. */
export function preferEngines(
  options: TargetOption[],
  preferred: readonly string[],
): TargetOption[] {
  const rank = (converter: string) => {
    const i = preferred.indexOf(converter);
    return i < 0 ? preferred.length : i;
  };
  return options.map((o) => ({
    ...o,
    // Array.prototype.sort is stable: converters with the same rank keep their order
    engines: [...o.engines].sort((a, b) => rank(a.converter) - rank(b.converter)),
  }));
}

/**
 * Splits options into the category's popular formats (in the order of `popular`) and the rest
 * (alphabetical).
 */
export function splitPopular(
  options: TargetOption[],
  popular: readonly string[],
): { popular: TargetOption[]; others: TargetOption[] } {
  const rank = (o: TargetOption) => popular.indexOf(o.key);
  return {
    popular: options.filter((o) => rank(o) >= 0).sort((a, b) => rank(a) - rank(b)),
    others: options
      .filter((o) => rank(o) < 0)
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  };
}

/** Options whose label or key contains the query (case-insensitive). */
export function filterTargets(options: TargetOption[], query: string): TargetOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((o) => o.label.toLowerCase().includes(q) || o.key.includes(q));
}

/** True when the converter can turn a file with these targets into the format `key`. */
export const supports = (map: TargetMap, converter: string, key: string) =>
  map[converter]?.some((target) => targetKey(target) === key) ?? false;

/** Readable names of the converters. */
export const ENGINE_LABELS: Record<string, string> = {
  rendered: "Seperti pratinjau",
  pdfpages: "pdftoppm (semua halaman)",
  inkscape: "Inkscape",
  libjxl: "libjxl",
  resvg: "resvg",
  vips: "libvips",
  libheif: "libheif",
  xelatex: "XeLaTeX",
  djvu: "DjVuLibre",
  calibre: "Calibre",
  dasel: "dasel",
  libreoffice: "LibreOffice",
  oxidocs: "oxidocs",
  pandoc: "Pandoc",
  msgconvert: "msgconvert",
  dvisvgm: "dvisvgm",
  imagemagick: "ImageMagick",
  graphicsmagick: "GraphicsMagick",
  assimp: "Assimp",
  ffmpeg: "FFmpeg",
  potrace: "Potrace",
  vtracer: "VTracer",
  vcf: "vcf",
  markitDown: "MarkItDown",
  pdftops: "pdftops",
  ocr: "OCR (PDF hasil scan)",
  smart: "AI vision",
  pdfslides: "LibreOffice Impress",
};

export const engineLabel = (converter: string) => ENGINE_LABELS[converter] ?? converter;

/** "−72%" / "+15%" / "±0%" from the size before to the size after. */
export function sizeChange(before: number, after: number): string {
  if (before <= 0) return "";
  const percent = Math.round(((after - before) / before) * 100);
  if (percent === 0) return "±0%";
  return percent < 0 ? `−${-percent}%` : `+${percent}%`;
}

/**
 * Files with the same key get the same targets, so the client asks the server once per key. The
 * key is the last two extensions (compound types such as "nii.gz" have at most two), lowercased.
 */
export function extensionKey(fileName: string): string {
  const parts = fileName.toLowerCase().split(".");
  if (parts.length < 2 || (parts[0] === "" && parts.length === 2)) return "";
  return parts.slice(Math.max(1, parts.length - 2)).join(".");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

export const STATUS_LABELS: Record<string, string> = {
  queued: "Antre",
  running: "Berjalan",
  done: "Selesai",
  partial: "Sebagian gagal",
  failed: "Gagal",
};

export const STAGE_LABELS: Record<string, string> = {
  downloading: "Mengunduh",
  processing: "Memproses",
};

/** Joins a folder label (Windows or POSIX) and a file name with the folder's own separator. */
export function joinLabel(folder: string, name: string): string {
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}${name}` : `${folder}${sep}${name}`;
}
