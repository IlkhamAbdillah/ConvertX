import { join } from "node:path";

import { Elysia, t } from "elysia";

import { isCategoryId } from "../categories";
import { serveFile } from "../helpers/serveFile";
import { type JobStore, jobStore } from "../jobs";
import { type PreviewCache, previewCache, PreviewError } from "../preview";
import { type UploadStore, uploadStore } from "../uploads";

const previewResponse = async (
  cache: PreviewCache,
  path: string,
  name: string,
  status: (code: 404 | 415 | 422 | 500, body: { error: string }) => unknown,
) => {
  try {
    const preview = await cache.get(path, name);
    return { kind: preview.kind, url: `/api/previews/${preview.key}` };
  } catch (error) {
    if (error instanceof PreviewError) return status(error.status, { error: error.message });
    console.error(`Preview of ${name} failed:`, error);
    return status(500, { error: "Pratinjau gagal dibuat" });
  }
};

/**
 * Workspace uploads, the files a convert job wrote, and server-made previews of both. All files go
 * through serveFile, which never lets them run as a page of this site.
 */
export const filesApi = ({
  uploads = uploadStore,
  previews = previewCache,
  jobs = jobStore,
}: { uploads?: UploadStore; previews?: PreviewCache; jobs?: JobStore } = {}) =>
  new Elysia({ prefix: "/api" })
    .post(
      "/uploads",
      async ({ body }) => {
        const files = Array.isArray(body.files) ? body.files : [body.files];
        const added = [];
        for (const file of files) added.push(await uploads.add(file));
        return added;
      },
      { body: t.Object({ files: t.Files() }) },
    )
    .get(
      "/uploads",
      ({ query, status }) => {
        if (query.category && !isCategoryId(query.category)) {
          return status(400, { error: "Kategori tidak dikenal" });
        }
        return uploads.list(
          query.category && isCategoryId(query.category) ? query.category : undefined,
        );
      },
      { query: t.Object({ category: t.Optional(t.String()) }) },
    )
    .delete(
      "/uploads/:id",
      async ({ params, status }) =>
        (await uploads.remove(params.id))
          ? { ok: true }
          : status(404, { error: "File tidak ditemukan" }),
      { params: t.Object({ id: t.String() }) },
    )
    .get(
      "/uploads/:id/file",
      ({ params, request, status }) => {
        const upload = uploads.get(params.id);
        if (!upload) return status(404, { error: "File tidak ditemukan" });
        return serveFile(uploads.path(upload), upload.name, request);
      },
      { params: t.Object({ id: t.String() }) },
    )
    .get(
      "/uploads/:id/preview",
      ({ params, status }) => {
        const upload = uploads.get(params.id);
        if (!upload) return status(404, { error: "File tidak ditemukan" });
        return previewResponse(previews, uploads.path(upload), upload.name, status);
      },
      { params: t.Object({ id: t.String() }) },
    )
    .get(
      "/jobs/:id/files/:name",
      ({ params, request, status }) => {
        const found = jobOutput(jobs, params.id, params.name);
        if (!found) return status(404, { error: "File tidak ditemukan" });
        return serveFile(found, params.name, request);
      },
      { params: t.Object({ id: t.String(), name: t.String() }) },
    )
    .get(
      "/jobs/:id/files/:name/preview",
      ({ params, status }) => {
        const found = jobOutput(jobs, params.id, params.name);
        if (!found) return status(404, { error: "File tidak ditemukan" });
        return previewResponse(previews, found, params.name, status);
      },
      { params: t.Object({ id: t.String(), name: t.String() }) },
    )
    .get(
      "/previews/:key",
      ({ params, request, status }) => {
        const preview = previews.path(params.key);
        if (!preview) return status(404, { error: "Pratinjau tidak ditemukan" });
        return serveFile(preview.path, preview.name, request);
      },
      { params: t.Object({ key: t.String() }) },
    );

/** Path of an output of a convert job; only names the job itself reported are served. */
function jobOutput(jobs: JobStore, jobId: string, name: string): string | undefined {
  const job = jobs.get(jobId);
  if (job?.kind !== "convert") return undefined;
  if (!job.files.some((file) => file.outputs.includes(name))) return undefined;
  return join(job.outputDir, name);
}
