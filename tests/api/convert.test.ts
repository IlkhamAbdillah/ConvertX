import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { html } from "@elysiajs/html";
import { Elysia } from "elysia";

import { configApi } from "../../src/api/config";
import {
  convertApi,
  describeResult,
  safeUploadName,
  startConvertJob,
  validateConvertRequest,
} from "../../src/api/convert";
import { jobsApi } from "../../src/api/jobs";
import { CONVERT_OUTPUT_DIR } from "../../src/helpers/env";
import { type Job, JobStore } from "../../src/jobs";

const root = mkdtempSync(join(tmpdir(), "convertx-api-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
const freshDirs = () => {
  const base = join(root, `case-${n++}`);
  return { outputDir: join(base, "out"), workDir: join(base, "work") };
};

const vcard = (name: string) =>
  new File([`BEGIN:VCARD\nFN:${name}\nEND:VCARD\n`], `${name}.vcf`, { type: "text/vcard" });

const app = new Elysia().use(html()).use(configApi).use(convertApi).use(jobsApi);

const waitForFinish = async (id: string): Promise<Job> => {
  for (let i = 0; i < 200; i++) {
    const job = (await (
      await app.handle(new Request(`http://localhost/api/jobs/${id}`))
    ).json()) as Job;
    if (["done", "partial", "failed"].includes(job.status)) return job;
    await Bun.sleep(10);
  }
  throw new Error("job did not finish");
};

describe("safeUploadName", () => {
  test.each([
    ["photo.png", "photo.png"],
    ["../../etc/passwd", "....etcpasswd"],
    ["a/b\\c.txt", "abc.txt"],
    ["", "file"],
    ["   ", "file"],
  ])("%p → %p", (input, expected) => {
    expect(safeUploadName(input)).toBe(expected);
  });
});

describe("validateConvertRequest", () => {
  test("accepts supported files and normalizes the target", () => {
    expect(validateConvertRequest(["a.vcf"], "csv", "vcf")).toEqual({ target: "csv" });
    expect(validateConvertRequest(["a.png"], "JPG", "vips")).toEqual({ target: "jpeg" });
  });

  test("rejects an empty upload", () => {
    expect(validateConvertRequest([], "csv", "vcf")).toEqual({ error: "No files uploaded" });
  });

  test("rejects unknown converters and targets the converter cannot produce", () => {
    expect(validateConvertRequest(["a.vcf"], "csv", "nope")).toHaveProperty("error");
    expect(validateConvertRequest(["a.vcf"], "pdf", "vcf")).toHaveProperty("error");
    expect(validateConvertRequest(["a.vcf"], "../csv", "vcf")).toHaveProperty("error");
  });

  test("names the files the converter cannot read", () => {
    expect(validateConvertRequest(["a.vcf", "b.png"], "csv", "vcf")).toEqual({
      error: 'Converter "vcf" cannot convert to "csv": b.png',
    });
  });
});

describe("startConvertJob", () => {
  test("converts in the background, reports progress and removes the uploads", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    const statuses: string[] = [];

    const { job, done } = await startConvertJob(store, {
      files: [vcard("Ann"), vcard("Bob")],
      target: "csv",
      converter: "vcf",
      ...dirs,
    });
    store.subscribe(job.id, (j) => statuses.push(j.status));
    await done;

    const finished = store.get(job.id)!;
    expect(finished.status).toBe("done");
    expect(finished.files).toEqual([
      { name: "Ann.vcf", status: "done", outputs: ["Ann.csv"] },
      { name: "Bob.vcf", status: "done", outputs: ["Bob.csv"] },
    ]);
    expect(statuses.at(-1)).toBe("done");
    expect(readFileSync(join(dirs.outputDir, "Ann.csv"), "utf8")).toContain("Ann");
    expect(readdirSync(dirs.workDir)).toEqual([]);
  });

  test("keeps two uploads with the same name apart", async () => {
    const store = new JobStore();
    const dirs = freshDirs();

    const { job, done } = await startConvertJob(store, {
      files: [vcard("Same"), vcard("Same")],
      target: "csv",
      converter: "vcf",
      ...dirs,
    });
    await done;

    expect(
      store
        .get(job.id)!
        .files.flatMap((f) => f.outputs)
        .sort(),
    ).toEqual(["Same (1).csv", "Same.csv"]);
  });

  test("marks files that fail and the job as failed", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    // msgconvert only converts msg → eml and refuses everything else, without needing the binary
    const mail = new File(["From: a@b.c"], "mail.eml");

    const { job, done } = await startConvertJob(store, {
      files: [mail],
      target: "msg",
      converter: "msgconvert",
      ...dirs,
    });
    await done;

    const finished = store.get(job.id)!;
    expect(finished.status).toBe("failed");
    expect(finished.files).toEqual([
      { name: "mail.eml", status: "failed", outputs: [], message: "Failed, check logs" },
    ]);
    expect(existsSync(join(dirs.workDir, `job-${job.id}`))).toBe(false);
  });

  test("fails the whole job when the output folder cannot be created", async () => {
    const store = new JobStore();
    const dirs = freshDirs();
    const blocker = join(root, `blocker-${n}`);
    await Bun.write(blocker, "a file, not a folder");

    const { job, done } = await startConvertJob(store, {
      files: [vcard("Blocked")],
      target: "csv",
      converter: "vcf",
      outputDir: join(blocker, "out"),
      workDir: dirs.workDir,
    });
    await done;

    const finished = store.get(job.id)!;
    expect(finished.status).toBe("failed");
    expect(finished.error).toBeString();
    expect(finished.files[0]?.status).toBe("failed");
  });
});

describe("describeResult", () => {
  test.each([
    ["Done", ["a.png"], { status: "done", outputs: ["a.png"] }],
    ["/work/a.eml", ["a.eml"], { status: "done", outputs: ["a.eml"] }],
    [
      "Done: resized to 256x256",
      ["a.ico"],
      { status: "done", outputs: ["a.ico"], message: "resized to 256x256" },
    ],
    ["Failed, check logs", [], { status: "failed", outputs: [], message: "Failed, check logs" }],
    [
      "File type not supported",
      [],
      { status: "failed", outputs: [], message: "File type not supported" },
    ],
    ["Done", [], { status: "failed", outputs: [], message: "Converter produced no output" }],
    [
      "Failed: Jalankan Ollama dulu.",
      [],
      { status: "failed", outputs: [], message: "Jalankan Ollama dulu." },
    ],
    [
      "Converter produced an empty file",
      [],
      { status: "failed", outputs: [], message: "Converter produced an empty file" },
    ],
  ])("%p with %p", (status, outputs, expected) => {
    expect(describeResult(status, outputs)).toEqual(expected as never);
  });
});

describe("HTTP API", () => {
  test("GET /api/config names the output folders", async () => {
    const res = await app.handle(new Request("http://localhost/api/config"));
    expect(await res.json()).toEqual({
      convertOutput: CONVERT_OUTPUT_DIR,
      downloadOutput: expect.any(String),
    });
  });

  test("GET /api/targets lists targets per converter, by file name or extension", async () => {
    const byFile = await app.handle(new Request("http://localhost/api/targets?file=x.vcf"));
    expect(await byFile.json()).toEqual({ vcf: ["csv"] });

    const compound = await app.handle(new Request("http://localhost/api/targets?file=scan.nii.gz"));
    expect(Object.keys(await compound.json()).length).toBeGreaterThan(0);

    const byExt = await app.handle(new Request("http://localhost/api/targets?ext=VCF"));
    expect(await byExt.json()).toEqual({ vcf: ["csv"] });

    const none = await app.handle(new Request("http://localhost/api/targets"));
    expect(none.status).toBe(400);
  });

  const post = (form: FormData) =>
    app.handle(new Request("http://localhost/api/convert", { method: "POST", body: form }));

  test("POST /api/convert starts a job that writes to the convert output folder", async () => {
    const form = new FormData();
    form.append("files", vcard("Api"));
    form.append("target", "csv");
    form.append("converter", "vcf");

    const res = await post(form);
    expect(res.status).toBe(200);
    const { jobId } = (await res.json()) as { jobId: string };

    const job = await waitForFinish(jobId);
    expect(job.status).toBe("done");
    expect(job.outputDir).toBe(CONVERT_OUTPUT_DIR);
    const output = job.files[0]!.outputs[0]!;
    expect(readFileSync(join(CONVERT_OUTPUT_DIR, output), "utf8")).toContain("Api");

    const list = (await (
      await app.handle(new Request("http://localhost/api/jobs"))
    ).json()) as Job[];
    expect(list.map((j) => j.id)).toContain(jobId);
  });

  test("POST /api/convert rejects unsupported requests with a reason", async () => {
    const form = new FormData();
    form.append("files", vcard("Bad"));
    form.append("target", "pdf");
    form.append("converter", "vcf");

    const res = await post(form);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("cannot produce");
  });

  test("POST /api/convert requires files", async () => {
    const form = new FormData();
    form.append("target", "csv");
    form.append("converter", "vcf");

    expect((await post(form)).status).toBe(422);
  });

  test("GET /api/jobs/:id answers 404 for unknown jobs", async () => {
    expect((await app.handle(new Request("http://localhost/api/jobs/nope"))).status).toBe(404);
    expect((await app.handle(new Request("http://localhost/api/jobs/nope/events"))).status).toBe(
      404,
    );
  });
});
