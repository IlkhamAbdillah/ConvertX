import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Folder where converted files end up (in Docker: /out/convert). */
export const CONVERT_OUTPUT_DIR = resolve(process.env.CONVERT_OUTPUT_DIR || "./data/convert");

/** Folder where files downloaded from a URL end up (in Docker: /out/downloads). */
export const DOWNLOAD_OUTPUT_DIR = resolve(process.env.DOWNLOAD_OUTPUT_DIR || "./data/downloads");

/** Scratch space for uploads and in-progress conversions. Cleaned after every job. */
export const WORK_DIR = resolve(process.env.WORK_DIR || join(tmpdir(), "convertx-work"));

export const MAX_CONVERT_PROCESS =
  process.env.MAX_CONVERT_PROCESS && Number(process.env.MAX_CONVERT_PROCESS) > 0
    ? Number(process.env.MAX_CONVERT_PROCESS)
    : 0;

/**
 * How the output folders are shown in the UI. In Docker the real paths are /out/..., so compose
 * sets these to the Windows paths the user recognizes.
 */
export const CONVERT_OUTPUT_LABEL = process.env.CONVERT_OUTPUT_LABEL || CONVERT_OUTPUT_DIR;
export const DOWNLOAD_OUTPUT_LABEL = process.env.DOWNLOAD_OUTPUT_LABEL || DOWNLOAD_OUTPUT_DIR;

/** The yt-dlp executable. In Docker it is a self-updating standalone binary. */
export const YTDLP_PATH = process.env.YTDLP_PATH || "yt-dlp";
