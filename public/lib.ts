// Pure helpers for the client, kept apart from the DOM code so they can be unit tested.

/** Targets per converter, as GET /api/targets returns them. */
export type TargetMap = Record<string, string[]>;

export type ConverterOption = { converter: string; targets: string[] };

/**
 * The converters that can handle every one of the files, each with the targets they offer for all
 * of them. Keeps the converter order of the first map (the server's priority order) and the target
 * order of each converter.
 */
export function commonTargets(maps: TargetMap[]): ConverterOption[] {
  const [first, ...rest] = maps;
  if (!first) return [];
  const options: ConverterOption[] = [];
  for (const [converter, targets] of Object.entries(first)) {
    const common = targets.filter((target) => rest.every((m) => m[converter]?.includes(target)));
    if (common.length > 0) options.push({ converter, targets: common });
  }
  return options;
}

/** Options whose converter or target contains the query (case-insensitive). */
export function filterOptions(options: ConverterOption[], query: string): ConverterOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options
    .map(({ converter, targets }) =>
      converter.toLowerCase().includes(q)
        ? { converter, targets }
        : { converter, targets: targets.filter((t) => t.toLowerCase().includes(q)) },
    )
    .filter((o) => o.targets.length > 0);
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
