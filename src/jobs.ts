import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

type JobKind = "convert" | "download";

/** partial = finished, but only some files succeeded. */
export type JobStatus = "queued" | "running" | "done" | "partial" | "failed";

type FileStatus = "pending" | "running" | "done" | "failed";

export type JobFile = {
  /** Input name: the uploaded file name, or the URL for a download. */
  name: string;
  status: FileStatus;
  /** Names of the files written to the job's output folder. */
  outputs: string[];
  /** Why it failed, or a converter message. */
  message?: string;
  /** The workspace upload this file was converted from (src/uploads.ts). */
  uploadId?: string;
};

export type Job = {
  id: string;
  kind: JobKind;
  status: JobStatus;
  createdAt: string;
  finishedAt?: string;
  /** Target format, e.g. "png" or "mp3". */
  target: string;
  /** Converter or downloader that handles the job, e.g. "vips" or "yt-dlp". */
  tool: string;
  /** Folder the outputs are written to. */
  outputDir: string;
  files: JobFile[];
  /** Title of what is being downloaded, once known. */
  title?: string;
  /** What a running download is doing: fetching data, or converting/merging it afterwards. */
  stage?: "downloading" | "processing";
  /** 0-100 for the stream that is being fetched (a video download fetches video, then audio). */
  progress?: number;
  /** Job-level error, when the job failed before or outside its files. */
  error?: string;
};

const FINISHED: ReadonlySet<JobStatus> = new Set(["done", "partial", "failed"]);

export const isFinished = (job: Job) => FINISHED.has(job.status);

/** Status of a finished job, from the statuses of its files. */
export const finalStatus = (files: JobFile[]): JobStatus => {
  const done = files.filter((f) => f.status === "done").length;
  if (files.length > 0 && done === files.length) return "done";
  if (done > 0) return "partial";
  return "failed";
};

type Listener = (job: Job) => void;

/**
 * Keeps the jobs of this server run in memory and tells subscribers about every change. Nothing is
 * persisted: after a restart the list is empty, while the output files stay where they are. Only
 * the newest `limit` jobs are kept; older finished jobs are forgotten.
 */
export class JobStore {
  private readonly jobs = new Map<string, Job>();
  private readonly events = new EventEmitter();

  constructor(private readonly limit = 200) {
    // one listener per open progress stream
    this.events.setMaxListeners(0);
  }

  create(init: Omit<Job, "id" | "status" | "createdAt">): Job {
    const job: Job = {
      ...init,
      id: randomUUID(),
      status: "queued",
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    this.prune();
    this.emit(job);
    return structuredClone(job);
  }

  get(id: string): Job | undefined {
    const job = this.jobs.get(id);
    return job && structuredClone(job);
  }

  /** Newest first. */
  list(): Job[] {
    return [...this.jobs.values()].reverse().map((job) => structuredClone(job));
  }

  /** Applies change to the job and notifies subscribers. Ignores unknown ids. */
  update(id: string, change: (job: Job) => void): Job | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    change(job);
    if (isFinished(job) && !job.finishedAt) {
      job.finishedAt = new Date().toISOString();
    }
    this.emit(job);
    return structuredClone(job);
  }

  /** Calls listener after every change of the job. Returns the unsubscribe function. */
  subscribe(id: string, listener: Listener): () => void {
    const event = `job:${id}`;
    this.events.on(event, listener);
    return () => this.events.off(event, listener);
  }

  private emit(job: Job) {
    this.events.emit(`job:${job.id}`, structuredClone(job));
  }

  private prune() {
    if (this.jobs.size <= this.limit) return;
    for (const [id, job] of this.jobs) {
      if (this.jobs.size <= this.limit) break;
      if (isFinished(job)) this.jobs.delete(id);
    }
  }
}

export const jobStore = new JobStore();
