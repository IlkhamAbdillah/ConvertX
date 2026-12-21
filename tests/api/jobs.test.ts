import { describe, expect, test } from "bun:test";

import { jobEventStream } from "../../src/api/jobs";
import { type Job, JobStore } from "../../src/jobs";

const readEvents = async (res: Response): Promise<Job[]> => {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((chunk) => chunk.startsWith("data: "))
    .map((chunk) => JSON.parse(chunk.slice("data: ".length)) as Job);
};

const newJob = (store: JobStore) =>
  store.create({ kind: "convert", target: "png", tool: "vips", outputDir: "/out", files: [] });

describe("jobEventStream", () => {
  test("returns undefined for unknown jobs", () => {
    expect(jobEventStream(new JobStore(), "nope")).toBeUndefined();
  });

  test("sends the current state first and every change until the job finishes", async () => {
    const store = new JobStore();
    const job = newJob(store);
    const res = jobEventStream(store, job.id)!;

    expect(res.headers.get("content-type")).toBe("text/event-stream");

    store.update(job.id, (j) => (j.status = "running"));
    store.update(job.id, (j) => (j.status = "done"));
    // changes after the end are not sent
    store.update(job.id, (j) => (j.error = "late"));

    const events = await readEvents(res);
    expect(events.map((e) => e.status)).toEqual(["queued", "running", "done"]);
    expect(events.at(-1)?.error).toBeUndefined();
  });

  test("sends one message and ends for a job that already finished", async () => {
    const store = new JobStore();
    const job = newJob(store);
    store.update(job.id, (j) => (j.status = "failed"));

    const events = await readEvents(jobEventStream(store, job.id)!);
    expect(events.map((e) => e.status)).toEqual(["failed"]);
  });
});
