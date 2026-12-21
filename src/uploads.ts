import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import sanitize from "sanitize-filename";

import { type CategoryId, categoryOf } from "./categories";
import { WORK_DIR } from "./helpers/env";

export type Upload = {
  id: string;
  /** Sanitized file name. */
  name: string;
  size: number;
  category: CategoryId;
  createdAt: string;
};

/** Safe name for an uploaded file; never empty, never a path. */
export const safeUploadName = (name: string): string => sanitize(name).trim() || "file";

/**
 * Files uploaded to a workspace. They stay on the server so they can be previewed and converted
 * more than once without uploading again. Kept in memory and under dir/<id>/<name>; removed when
 * the user deletes them, after maxAgeMs, when there are more than limit, or on restart (the server
 * empties WORK_DIR when it starts).
 */
export class UploadStore {
  private readonly uploads = new Map<string, Upload>();

  constructor(
    private readonly dir: string,
    private readonly limit = 200,
    private readonly maxAgeMs = 24 * 60 * 60 * 1000,
  ) {}

  async add(file: File): Promise<Upload> {
    await this.expire();
    const upload: Upload = {
      id: randomUUID(),
      name: safeUploadName(file.name),
      size: file.size,
      category: categoryOf(file.name),
      createdAt: new Date().toISOString(),
    };
    await mkdir(join(this.dir, upload.id), { recursive: true });
    await Bun.write(this.path(upload), file);
    this.uploads.set(upload.id, upload);
    return { ...upload };
  }

  get(id: string): Upload | undefined {
    const upload = this.uploads.get(id);
    return upload && { ...upload };
  }

  /** Oldest first, optionally only one category. */
  list(category?: CategoryId): Upload[] {
    return [...this.uploads.values()]
      .filter((upload) => !category || upload.category === category)
      .map((upload) => ({ ...upload }));
  }

  path(upload: Pick<Upload, "id" | "name">): string {
    return join(this.dir, upload.id, upload.name);
  }

  async remove(id: string): Promise<boolean> {
    if (!this.uploads.delete(id)) return false;
    await rm(join(this.dir, id), { recursive: true, force: true });
    return true;
  }

  private async expire() {
    const cutoff = Date.now() - this.maxAgeMs;
    const all = [...this.uploads.values()];
    const old = all.filter((upload) => Date.parse(upload.createdAt) < cutoff);
    const excess = all.length - old.length - (this.limit - 1);
    const toRemove = [
      ...old,
      ...(excess > 0 ? all.filter((u) => !old.includes(u)).slice(0, excess) : []),
    ];
    for (const upload of toRemove) await this.remove(upload.id);
  }
}

export const uploadStore = new UploadStore(join(WORK_DIR, "uploads"));
