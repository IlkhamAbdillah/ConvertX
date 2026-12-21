import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { Elysia, t } from "elysia";

import {
  EMPTY_OUTPUT,
  isConversionFailure,
  getPossibleTargets,
  getTargetsForConverter,
  handleConvert,
  parseFileName,
} from "../converters/main";
import { CONVERT_OUTPUT_DIR, WORK_DIR } from "../helpers/env";
import { normalizeFiletype } from "../helpers/normalizeFiletype";
import { finalStatus, type Job, type JobFile, jobStore, type JobStore } from "../jobs";
import { safeUploadName, type UploadStore, uploadStore } from "../uploads";

export { safeUploadName };

/** Targets the converter offers for a file name, or [] when it cannot read that file type. */
const targetsFor = (fileName: string, converter: string): string[] =>
  getPossibleTargets(parseFileName(fileName).filetype)[converter] ?? [];

/**
 * Checks a convert request. Returns the normalized target, or an error message that names what is
 * wrong.
 */
export function validateConvertRequest(
  fileNames: string[],
  target: string,
  converter: string,
): { target: string } | { error: string } {
  if (fileNames.length === 0) {
    return { error: "No files uploaded" };
  }
  const normalized = normalizeFiletype(target.trim());
  if (!getTargetsForConverter(converter).some((t) => normalizeFiletype(t) === normalized)) {
    return { error: `Converter "${converter}" cannot produce "${target}"` };
  }
  const unsupported = fileNames.filter(
    (name) => !targetsFor(name, converter).some((t) => normalizeFiletype(t) === normalized),
  );
  if (unsupported.length > 0) {
    return {
      error: `Converter "${converter}" cannot convert to "${target}": ${unsupported.join(", ")}`,
    };
  }
  return { target: normalized };
}

/**
 * Turns a converter result into a file status. Success means the converter did not report a
 * failure and wrote at least one file. Converters report success in different ways ("Done",
 * "Done: resized to 256x256", or the output path), so only extra notes starting with "Done:" are
 * kept as a message.
 */
export function describeResult(
  status: string,
  outputs: string[],
): Pick<JobFile, "status" | "outputs" | "message"> {
  if (isConversionFailure(status) || status === EMPTY_OUTPUT) {
    // "Failed: <what to do>" from a ConverterError: show only the message
    return { status: "failed", outputs, message: status.replace(/^Failed: /, "") };
  }
  if (outputs.length === 0) {
    return { status: "failed", outputs, message: "Converter produced no output" };
  }
  const note = status.startsWith("Done:") ? status.slice("Done:".length).trim() : "";
  return note ? { status: "done", outputs, message: note } : { status: "done", outputs };
}

/**
 * Saves the uploads under workDir/<jobId>, creates the job and converts in the background. Each
 * upload gets its own folder so two files with the same name do not clash. The uploads are removed
 * when the job finishes.
 */
export async function startConvertJob(
  store: JobStore,
  {
    files,
    target,
    converter,
    outputDir,
    workDir,
  }: { files: File[]; target: string; converter: string; outputDir: string; workDir: string },
) {
  const names = files.map((file) => safeUploadName(file.name));
  const job = store.create({
    kind: "convert",
    target,
    tool: converter,
    outputDir,
    files: names.map((name) => ({ name, status: "pending", outputs: [] })),
  });

  const jobDir = join(workDir, `job-${job.id}`);
  const inputPaths: string[] = [];
  for (const [i, file] of files.entries()) {
    const path = join(jobDir, `upload-${i}`, names[i]!);
    await Bun.write(path, file);
    inputPaths.push(path);
  }

  const done = runConvertJob(store, job, { inputPaths, target, converter, outputDir, jobDir });
  return { job, done };
}

/**
 * Converts files the user uploaded to a workspace earlier (see src/uploads.ts). The uploads stay
 * where they are, so they can be converted again; each job file remembers its upload.
 */
function startUploadConvertJob(
  store: JobStore,
  uploads: UploadStore,
  {
    uploadIds,
    target,
    converter,
    outputDir,
    workDir,
  }: { uploadIds: string[]; target: string; converter: string; outputDir: string; workDir: string },
) {
  const items = [...new Set(uploadIds)].map((id) => uploads.get(id)!);
  const job = store.create({
    kind: "convert",
    target,
    tool: converter,
    outputDir,
    files: items.map((u) => ({ name: u.name, uploadId: u.id, status: "pending", outputs: [] })),
  });
  const done = runConvertJob(store, job, {
    inputPaths: items.map((u) => uploads.path(u)),
    target,
    converter,
    outputDir,
    jobDir: join(workDir, `job-${job.id}`),
  });
  return { job, done };
}

/** Runs the conversion of a created job and removes jobDir afterwards. */
async function runConvertJob(
  store: JobStore,
  job: Job,
  {
    inputPaths,
    target,
    converter,
    outputDir,
    jobDir,
  }: { inputPaths: string[]; target: string; converter: string; outputDir: string; jobDir: string },
) {
  store.update(job.id, (j) => {
    j.status = "running";
    for (const f of j.files) f.status = "running";
  });
  try {
    await mkdir(outputDir, { recursive: true });
    await handleConvert({
      inputPaths,
      outputDir,
      workDir: join(jobDir, "work"),
      convertTo: target,
      converterName: converter,
      onFileDone: (result) => {
        const index = inputPaths.indexOf(result.input);
        store.update(job.id, (j) => {
          const file = j.files[index];
          if (!file) return;
          Object.assign(file, describeResult(result.status, result.outputs));
        });
      },
    });
    store.update(job.id, (j) => {
      j.status = finalStatus(j.files);
    });
  } catch (error) {
    console.error(`Convert job ${job.id} failed:`, error);
    store.update(job.id, (j) => {
      for (const f of j.files) {
        if (f.status !== "done") f.status = "failed";
      }
      j.status = "failed";
      j.error = error instanceof Error ? error.message : String(error);
    });
  } finally {
    await rm(jobDir, { recursive: true, force: true });
  }
}

export const convertApi = new Elysia({ prefix: "/api" })
  .get(
    "/targets",
    ({ query, status }) => {
      const filetype = query.file ? parseFileName(query.file).filetype : (query.ext ?? "");
      if (!filetype) {
        return status(400, { error: "Give ?file=<name> or ?ext=<extension>" });
      }
      return getPossibleTargets(filetype);
    },
    { query: t.Object({ file: t.Optional(t.String()), ext: t.Optional(t.String()) }) },
  )
  .post(
    "/convert",
    async ({ body, status }) => {
      const files = Array.isArray(body.files) ? body.files : [body.files];
      const checked = validateConvertRequest(
        files.map((f) => safeUploadName(f.name)),
        body.target,
        body.converter,
      );
      if ("error" in checked) {
        return status(400, { error: checked.error });
      }
      const { job } = await startConvertJob(jobStore, {
        files,
        target: checked.target,
        converter: body.converter,
        outputDir: CONVERT_OUTPUT_DIR,
        workDir: WORK_DIR,
      });
      return { jobId: job.id };
    },
    {
      body: t.Object({
        files: t.Files(),
        target: t.String({ minLength: 1 }),
        converter: t.String({ minLength: 1 }),
      }),
    },
  )
  .post(
    "/uploads/convert",
    ({ body, status }) => {
      const uploads = body.uploads.map((id) => uploadStore.get(id));
      if (uploads.length === 0 || uploads.some((u) => !u)) {
        return status(404, { error: "File tidak ditemukan, unggah ulang" });
      }
      const checked = validateConvertRequest(
        uploads.map((u) => u!.name),
        body.target,
        body.converter,
      );
      if ("error" in checked) {
        return status(400, { error: checked.error });
      }
      const { job } = startUploadConvertJob(jobStore, uploadStore, {
        uploadIds: body.uploads,
        target: checked.target,
        converter: body.converter,
        outputDir: CONVERT_OUTPUT_DIR,
        workDir: WORK_DIR,
      });
      return { jobId: job.id };
    },
    {
      body: t.Object({
        uploads: t.Array(t.String(), { minItems: 1, maxItems: 500 }),
        target: t.String({ minLength: 1 }),
        converter: t.String({ minLength: 1 }),
      }),
    },
  );
