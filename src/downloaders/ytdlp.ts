import { spawn as spawnOriginal } from "node:child_process";

import { YTDLP_PATH } from "../helpers/env";

export const DOWNLOAD_FORMATS = ["mp3", "mp4"] as const;
export type DownloadFormat = (typeof DOWNLOAD_FORMATS)[number];

/** Highest video height to fetch; "best" means no limit. Ignored for mp3. */
export const VIDEO_QUALITIES = ["best", "2160", "1440", "1080", "720", "480", "360"] as const;
export type VideoQuality = (typeof VIDEO_QUALITIES)[number];

/** The parts of a child process the downloader uses, so tests can pass a fake one. */
export type ChildLike = {
  pid?: number | undefined;
  stdout: NodeJS.ReadableStream | null;
  stderr: NodeJS.ReadableStream | null;
  kill: (signal?: NodeJS.Signals) => boolean;
  on(event: "close", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
};
export type SpawnFn = (cmd: string, args: string[]) => ChildLike;

// detached: yt-dlp gets its own process group, so cancelling can also stop the ffmpeg it started
const spawnDefault: SpawnFn = (cmd, args) =>
  spawnOriginal(cmd, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });

/** Stops the process and everything it started. */
function killTree(child: ChildLike) {
  if (child.pid !== undefined) {
    try {
      process.kill(-child.pid, "SIGTERM");
      return;
    } catch {
      // not a process group leader (e.g. a fake in tests): fall back to the process itself
    }
  }
  child.kill("SIGTERM");
}

/** Returns the URL as yt-dlp should get it, or an error message. Only web URLs are allowed. */
export function validateUrl(input: string): { url: string } | { error: string } {
  const trimmed = input.trim();
  if (trimmed === "") return { error: "URL is empty" };
  if (trimmed.length > 2048) return { error: "URL is too long" };
  if (/\s/.test(trimmed)) return { error: "URL must not contain spaces" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { error: "Not a valid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "Only http:// and https:// URLs are allowed" };
  }
  return { url: parsed.href };
}

// Marker lines yt-dlp prints through the progress templates below, parsed by parseOutputLine.
const PROGRESS_MARK = "CXPROG";
const POST_MARK = "CXPOST";

/**
 * Arguments for one download into workDir. The URL comes last, after "--", so it can never be read
 * as an option. Files are written with Windows-safe names because the output folder is on NTFS.
 */
export function buildArgs(
  url: string,
  format: DownloadFormat,
  quality: VideoQuality,
  workDir: string,
): string[] {
  const common = [
    "--newline",
    "--no-colors",
    "--no-playlist",
    "--no-overwrites",
    "--no-mtime",
    "--windows-filenames",
    "--embed-metadata",
    "--progress-template",
    `download:${PROGRESS_MARK}|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(info.title)s`,
    "--progress-template",
    `postprocess:${POST_MARK}|%(progress.postprocessor)s`,
    "--paths",
    workDir,
    "--output",
    "%(title).180B.%(ext)s",
  ];

  const formatArgs =
    format === "mp3"
      ? ["--extract-audio", "--audio-format", "mp3", "--audio-quality", "0", "--embed-thumbnail"]
      : [
          "--format",
          quality === "best"
            ? "bv*+ba/b"
            : `bv*[height<=${quality}]+ba/b[height<=${quality}]/bv*+ba/b`,
          // highest resolution first; at equal resolution prefer codecs every player can open
          "--format-sort",
          "res,vcodec:h264,acodec:m4a",
          "--merge-output-format",
          "mp4",
          "--remux-video",
          "mp4",
        ];

  return [...common, ...formatArgs, "--", url];
}

export type OutputEvent =
  | { type: "progress"; percent?: number; title?: string }
  | { type: "processing" }
  | { type: "error"; message: string };

const toNumber = (value: string | undefined): number | undefined => {
  if (value === undefined || value === "NA" || value === "None" || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

/** Interprets one line of yt-dlp output, or returns undefined for lines that do not matter. */
export function parseOutputLine(line: string): OutputEvent | undefined {
  const text = line.trim();
  if (text.startsWith(`${PROGRESS_MARK}|`)) {
    const [, downloaded, total, estimate, ...titleParts] = text.split("|");
    const done = toNumber(downloaded);
    const size = toNumber(total) ?? toNumber(estimate);
    const title = titleParts.join("|");
    const percent =
      done !== undefined && size !== undefined && size > 0
        ? Math.min(100, Math.max(0, (done / size) * 100))
        : undefined;
    return {
      type: "progress",
      ...(percent !== undefined && { percent }),
      ...(title && title !== "NA" && { title }),
    };
  }
  if (text.startsWith(`${POST_MARK}|`)) {
    return { type: "processing" };
  }
  if (text.startsWith("ERROR:")) {
    return { type: "error", message: cleanErrorMessage(text) };
  }
  return undefined;
}

/**
 * Makes a yt-dlp error readable: drops the "ERROR:" prefix and the "[extractor] id:" part, and the
 * hints about bug reports that only matter to yt-dlp developers.
 */
export function cleanErrorMessage(line: string): string {
  return line
    .replace(/^ERROR:\s*/, "")
    .replace(/^\[[^\]]+\]\s*[^\s:]+:\s*/, "")
    .replace(/;?\s*please report this issue.*$/i, "")
    .trim();
}

/** Calls onLine for every complete line of the stream. */
function forEachLine(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void) {
  if (!stream) return;
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n|\r/);
    buffer = lines.pop() ?? "";
    for (const line of lines) onLine(line);
  });
  stream.on("end", () => {
    if (buffer) onLine(buffer);
    buffer = "";
  });
}

export type DownloadHandle = {
  /** Resolves when yt-dlp exits: ok, or the most useful error message it printed. */
  done: Promise<{ ok: true } | { ok: false; error: string }>;
  /** Stops the download. */
  cancel: () => void;
};

/** Runs yt-dlp for one URL and reports what it prints. Never throws; failures resolve done. */
export function runDownload({
  url,
  format,
  quality,
  workDir,
  onEvent,
  spawn = spawnDefault,
}: {
  url: string;
  format: DownloadFormat;
  quality: VideoQuality;
  workDir: string;
  onEvent: (event: OutputEvent) => void;
  spawn?: SpawnFn;
}): DownloadHandle {
  let cancelled = false;
  let child: ChildLike | undefined;

  const done = new Promise<{ ok: true } | { ok: false; error: string }>((resolve) => {
    let lastError: string | undefined;
    const stderrTail: string[] = [];

    try {
      child = spawn(YTDLP_PATH, buildArgs(url, format, quality, workDir));
    } catch (error) {
      resolve({ ok: false, error: `Could not start yt-dlp: ${String(error)}` });
      return;
    }

    const handleLine = (line: string, fromStderr: boolean) => {
      const event = parseOutputLine(line);
      if (event?.type === "error") lastError = event.message;
      if (event) onEvent(event);
      if (fromStderr && line.trim()) {
        stderrTail.push(line.trim());
        if (stderrTail.length > 5) stderrTail.shift();
      }
    };
    // progress goes to stdout normally, but to stderr in some modes: read both
    forEachLine(child.stdout, (line) => handleLine(line, false));
    forEachLine(child.stderr, (line) => handleLine(line, true));

    child.on("error", (error) => {
      resolve({
        ok: false,
        error:
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "yt-dlp is not installed"
            : `yt-dlp failed to start: ${error.message}`,
      });
    });
    child.on("close", (code) => {
      if (cancelled) {
        resolve({ ok: false, error: "Cancelled" });
      } else if (code === 0) {
        resolve({ ok: true });
      } else {
        resolve({
          ok: false,
          error: lastError ?? stderrTail.at(-1) ?? `yt-dlp exited with code ${code}`,
        });
      }
    });
  });

  return {
    done,
    cancel: () => {
      cancelled = true;
      if (child) killTree(child);
    },
  };
}

/** Runs yt-dlp with args and collects its output. */
function runCollect(
  args: string[],
  spawn: SpawnFn,
): Promise<{ code: number | null; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let child: ChildLike;
    try {
      child = spawn(YTDLP_PATH, args);
    } catch (error) {
      resolve({ code: null, stdout, stderr, error: String(error) });
      return;
    }
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (c: string) => (stdout += c));
    child.stderr?.on("data", (c: string) => (stderr += c));
    child.on("error", (error) =>
      resolve({
        code: null,
        stdout,
        stderr,
        error:
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "yt-dlp is not installed"
            : error.message,
      }),
    );
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

/** The installed yt-dlp version, e.g. "2026.12.01", or undefined when it is not installed. */
export async function getVersion(spawn: SpawnFn = spawnDefault): Promise<string | undefined> {
  const result = await runCollect(["--version"], spawn);
  const version = result.stdout.trim().split("\n")[0]?.trim();
  return result.code === 0 && version ? version : undefined;
}

export const UPDATE_CHANNELS = ["stable", "nightly"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

let updating: Promise<UpdateResult> | undefined;

export type UpdateResult = {
  ok: boolean;
  before?: string;
  after?: string;
  /** What yt-dlp printed, for showing when something went wrong. */
  output: string;
};

/**
 * Updates yt-dlp in place to the newest release of the channel. Only works for the standalone
 * binary (not pip installs) and needs write access to it. Concurrent calls share one update.
 */
export function update(
  channel: UpdateChannel = "stable",
  spawn: SpawnFn = spawnDefault,
): Promise<UpdateResult> {
  updating ??= (async () => {
    try {
      const before = await getVersion(spawn);
      const result = await runCollect(["--update-to", channel], spawn);
      const after = await getVersion(spawn);
      const output = [result.error, result.stdout.trim(), result.stderr.trim()]
        .filter(Boolean)
        .join("\n");
      return {
        ok: result.code === 0,
        ...(before && { before }),
        ...(after && { after }),
        output,
      };
    } finally {
      updating = undefined;
    }
  })();
  return updating;
}
