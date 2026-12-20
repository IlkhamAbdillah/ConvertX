import { describe, expect, test } from "bun:test";

import { finalStatus, type JobFile, JobStore } from "../src/jobs";

const file = (status: JobFile["status"]): JobFile => ({ name: "x", status, outputs: [] });

const newJob = (store: JobStore) =>
  store.create({ kind: "convert", target: "png", tool: "vips", outputDir: "/out", files: [] });

describe("JobStore", () => {
  test("creates queued jobs with unique ids", () => {
    const store = new JobStore();
    const a = newJob(store);
    const b = newJob(store);

    expect(a.status).toBe("queued");
    expect(a.id).not.toBe(b.id);
    expect(store.get(a.id)).toEqual(a);
  });

  test("lists newest first", () => {
    const store = new JobStore();
    const a = newJob(store);
    const b = newJob(store);

    expect(store.list().map((j) => j.id)).toEqual([b.id, a.id]);
  });

  test("returns copies, so callers cannot change stored jobs", () => {
    const store = new JobStore();
    const job = newJob(store);

    store.get(job.id)!.status = "done";

    expect(store.get(job.id)?.status).toBe("queued");
  });

  test("notifies subscribers of changes until they unsubscribe", () => {
    const store = new JobStore();
    const job = newJob(store);
    const seen: string[] = [];

    const unsubscribe = store.subscribe(job.id, (j) => seen.push(j.status));
    store.update(job.id, (j) => {
      j.status = "running";
    });
    unsubscribe();
    store.update(job.id, (j) => {
      j.status = "done";
    });

    expect(seen).toEqual(["running"]);
  });

  test("stamps finishedAt once the job finishes", () => {
    const store = new JobStore();
    const job = newJob(store);

    expect(store.update(job.id, (j) => (j.status = "running"))?.finishedAt).toBeUndefined();
    expect(store.update(job.id, (j) => (j.status = "done"))?.finishedAt).toBeString();
  });

  test("ignores updates of unknown jobs", () => {
    expect(new JobStore().update("nope", () => {})).toBeUndefined();
  });

  test("forgets the oldest finished jobs past the limit, never running ones", () => {
    const store = new JobStore(2);
    const running = newJob(store);
    store.update(running.id, (j) => (j.status = "running"));
    const finished = newJob(store);
    store.update(finished.id, (j) => (j.status = "done"));
    const latest = newJob(store);

    expect(store.list().map((j) => j.id)).toEqual([latest.id, running.id]);
  });
});

describe("finalStatus", () => {
  test.each([
    [["done", "done"], "done"],
    [["done", "failed"], "partial"],
    [["failed", "failed"], "failed"],
    [[], "failed"],
  ] as const)("%p → %s", (statuses, expected) => {
    expect(finalStatus(statuses.map(file))).toBe(expected);
  });
});
