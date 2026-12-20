import { mkdir, readdir, rm } from "node:fs/promises";
import { extname, join } from "node:path";

import { Elysia, t } from "elysia";

import {
  type DownloadFormat,
  DOWNLOAD_FORMATS,
  getVersion,
  runDownload,
  type SpawnFn,
  update,
  UPDATE_CHANNELS,
  validateUrl,
  type VideoQuality,
  VIDEO_QUALITIES,
} from "../downloaders/ytdlp";
import { DOWNLOAD_OUTPUT_DIR, WORK_DIR } from "../helpers/env";
import { moveToUniquePath } from "../helpers/uniquePath";
import { jobStore, type JobStore } from "../jobs";

/** Cancel functions of the downloads that are still running, by job id. */
const running = new Map<string, () => void>();

/** Stops a running download. Returns false when the job is not a running download. */
export function cancelDownload(id: string): boolean {
  const cancel = running.get(id);
  if (!cancel) return false;
  cancel();
  return true;
}

/**
 * Creates a download job and runs yt-dlp in the background in its own folder under workDir. When
 * it succeeds, the finished files of the requested format are moved into outputDir (never
 * overwriting, a taken name becomes "name (1).ext"); half-finished and temporary files stay behind
 * and are removed with the folder.
 */
export function startDownloadJob(
  store: JobStore,
  {
    url,
    format,
    quality,
    outputDir,
    workDir,
    spawn,
  }: {
    url: string;
    format: DownloadFormat;
    quality: VideoQuality;
    outputDir: string;
    workDir: string;
    spawn?: SpawnFn;
  },
) {
  const job = store.create({
    kind: "download",
    target: format,
    tool: "yt-dlp",
    outputDir,
    files: [{ name: url, status: "pending", outputs: [] }],
  });
  const jobDir = join(workDir, `download-${job.id}`);

  const run = async () => {
    try {
      await mkdir(jobDir, { recursive: true });
      await mkdir(outputDir, { recursive: true });
      store.update(job.id, (j) => {
        j.status = "running";
        j.stage = "downloading";
        j.files[0]!.status = "running";
      });

      let lastPercent: number | undefined;
      const handle = runDownload({
        url,
        format,
        quality,
        workDir: jobDir,
        onEvent: (event) => {
          if (event.type === "progress") {
            // yt-dlp prints many lines per second: only pass on whole-percent changes
            const percent = event.percent === undefined ? undefined : Math.floor(event.percent);
            const current = store.get(job.id);
            if (percent === lastPercent && (!event.title || current?.title === event.title)) {
              return;
            }
            lastPercent = percent;
            store.update(job.id, (j) => {
              j.stage = "downloading";
              if (percent !== undefined) j.progress = percent;
              if (event.title) j.title = event.title;
            });
          } else if (event.type === "processing") {
            if (store.get(job.id)?.stage !== "processing") {
              store.update(job.id, (j) => {
                j.stage = "processing";
              });
            }
          }
        },
        ...(spawn && { spawn }),
      });
      running.set(job.id, handle.cancel);
      const result = await handle.done;

      if (!result.ok) {
        throw new Error(result.error);
      }

      const produced = (await readdir(jobDir))
        .filter((name) => extname(name).toLowerCase() === `.${format}`)
        .sort();
      if (produced.length === 0) {
        throw new Error(`yt-dlp finished but produced no .${format} file`);
      }
      const outputs: string[] = [];
      for (const name of produced) {
        outputs.push(await moveToUniquePath(join(jobDir, name), outputDir, name));
      }

      store.update(job.id, (j) => {
        j.status = "done";
        j.progress = 100;
        delete j.stage;
        j.files[0]!.status = "done";
        j.files[0]!.outputs = outputs;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      store.update(job.id, (j) => {
        j.status = "failed";
        delete j.stage;
        j.error = message;
        j.files[0]!.status = "failed";
        j.files[0]!.message = message;
      });
    } finally {
      running.delete(job.id);
      await rm(jobDir, { recursive: true, force: true });
    }
  };

  const done = run();
  return { job, done };
}

export const downloadApi = new Elysia({ prefix: "/api" })
  .post(
    "/download",
    ({ body, status }) => {
      const checked = validateUrl(body.url);
      if ("error" in checked) {
        return status(400, { error: checked.error });
      }
      const { job } = startDownloadJob(jobStore, {
        url: checked.url,
        format: body.format,
        quality: body.quality ?? "best",
        outputDir: DOWNLOAD_OUTPUT_DIR,
        workDir: WORK_DIR,
      });
      return { jobId: job.id };
    },
    {
      body: t.Object({
        url: t.String(),
        format: t.UnionEnum(DOWNLOAD_FORMATS),
        quality: t.Optional(t.UnionEnum(VIDEO_QUALITIES)),
      }),
    },
  )
  .post(
    "/jobs/:id/cancel",
    ({ params, status }) =>
      cancelDownload(params.id)
        ? { cancelled: true }
        : status(409, { error: "Not a running download" }),
    { params: t.Object({ id: t.String() }) },
  )
  .get("/ytdlp/version", async () => ({ version: (await getVersion()) ?? null }))
  .post(
    "/ytdlp/update",
    async ({ body, status }) => {
      const result = await update(body?.channel ?? "stable");
      return result.ok ? result : status(500, result);
    },
    {
      body: t.Optional(t.Object({ channel: t.Optional(t.UnionEnum(UPDATE_CHANNELS)) })),
    },
  );
