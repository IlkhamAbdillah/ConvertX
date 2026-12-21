import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Elysia } from "elysia";

import { cancelDownload, downloadApi, startDownloadJob } from "../../src/api/download";
import { type Job, JobStore } from "../../src/jobs";
import { fakeSpawn } from "../downloaders/fakeSpawn";

const root = mkdtempSync(join(tmpdir(), "convertx-dl-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
const freshDirs = () => {
  const base = join(root, `case-${n++}`);
  return { outputDir: join(base, "out"), workDir: join(base, "work") };
};

const URL = "https://example.com/watch?v=1";
const progress = (done: number, total: number, title = "Song") =>
  `CXPROG|${done}|${total}|NA|${title}`;

describe("startDownloadJob", () => {
  test("downloads, reports progress and moves the result into the output folder", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    const { spawn, calls } = fakeSpawn({
      stdout: [
        progress(0, 100),
        progress(50, 100),
        progress(50, 100),
        progress(100, 100),
        "CXPOST|x",
      ],
      files: ["Song.mp3", "Song.webm.part", "Song.jpg"],
    });
    const seen: Job[] = [];

    const { job, done } = startDownloadJob(store, {
      url: URL,
      format: "mp3",
      quality: "best",
      ...dirs,
      spawn,
    });
    store.subscribe(job.id, (j) => seen.push(j));
    await done;

    const finished = store.get(job.id)!;
    expect(finished).toMatchObject({
      kind: "download",
      status: "done",
      target: "mp3",
      tool: "yt-dlp",
      title: "Song",
      progress: 100,
      files: [{ name: URL, status: "done", outputs: ["Song.mp3"] }],
    });
    expect(finished.stage).toBeUndefined();
    expect(readdirSync(dirs.outputDir)).toEqual(["Song.mp3"]);
    expect(readdirSync(dirs.workDir)).toEqual([]);
    expect(calls[0]?.args.at(-1)).toBe(URL);

    // the repeated 50% line is not passed on, the stages are
    const percents = seen.map((j) => j.progress).filter((p) => p !== undefined);
    expect(percents).toEqual([0, 50, 100, 100, 100]);
    expect(seen.some((j) => j.stage === "processing")).toBe(true);
  });

  test("never overwrites a file already in the output folder", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    const { spawn } = fakeSpawn({ files: ["Song.mp4"] });
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dirs.outputDir, { recursive: true });
    writeFileSync(join(dirs.outputDir, "Song.mp4"), "old");

    const { job, done } = startDownloadJob(store, {
      url: URL,
      format: "mp4",
      quality: "720",
      ...dirs,
      spawn,
    });
    await done;

    expect(store.get(job.id)?.files[0]?.outputs).toEqual(["Song (1).mp4"]);
  });

  test("fails with yt-dlp's error and keeps nothing", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    const { spawn } = fakeSpawn({
      stderr: ["ERROR: [youtube] abc: Video unavailable"],
      files: ["half.mp3.part"],
      code: 1,
    });

    const { job, done } = startDownloadJob(store, {
      url: URL,
      format: "mp3",
      quality: "best",
      ...dirs,
      spawn,
    });
    await done;

    expect(store.get(job.id)).toMatchObject({
      status: "failed",
      error: "Video unavailable",
      files: [{ status: "failed", message: "Video unavailable", outputs: [] }],
    });
    expect(readdirSync(dirs.outputDir)).toEqual([]);
    expect(existsSync(join(dirs.workDir, `download-${job.id}`))).toBe(false);
  });

  test("fails when yt-dlp succeeds without a file of the requested format", async () => {
    const store = new JobStore();
    const { spawn } = fakeSpawn({ files: ["Song.webm"] });

    const { job, done } = startDownloadJob(store, {
      url: URL,
      format: "mp4",
      quality: "best",
      ...freshDirs(),
      spawn,
    });
    await done;

    expect(store.get(job.id)?.error).toBe("yt-dlp finished but produced no .mp4 file");
  });

  test("can be cancelled while running, and only then", async () => {
    const store = new JobStore();
    const { spawn } = fakeSpawn({ stdout: [progress(1, 10)], waitForKill: true });

    const { job, done } = startDownloadJob(store, {
      url: URL,
      format: "mp3",
      quality: "best",
      ...freshDirs(),
      spawn,
    });
    await Bun.sleep(20);
    expect(cancelDownload(job.id)).toBe(true);
    await done;

    expect(store.get(job.id)).toMatchObject({ status: "failed", error: "Cancelled" });
    expect(cancelDownload(job.id)).toBe(false);
  });
});

describe("HTTP API", () => {
  const app = new Elysia().use(downloadApi);
  const postJson = (path: string, body: unknown) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  test("POST /api/download rejects invalid URLs with a reason", async () => {
    const res = await postJson("/api/download", { url: "file:///etc/passwd", format: "mp3" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Only http:// and https:// URLs are allowed" });
  });

  test("POST /api/download rejects unknown formats and qualities", async () => {
    expect((await postJson("/api/download", { url: URL, format: "wav" })).status).toBe(422);
    expect(
      (await postJson("/api/download", { url: URL, format: "mp4", quality: "999" })).status,
    ).toBe(422);
  });

  test("POST /api/jobs/:id/cancel answers 409 for jobs that are not running downloads", async () => {
    expect((await postJson("/api/jobs/nope/cancel", {})).status).toBe(409);
  });
});
