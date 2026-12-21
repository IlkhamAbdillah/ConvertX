import { constants } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import { join, parse } from "node:path";

/** Returns "name.ext", "name (1).ext", "name (2).ext", ... for attempt 0, 1, 2, ... */
export const numberedName = (fileName: string, attempt: number): string => {
  if (attempt === 0) {
    return fileName;
  }
  const { name, ext } = parse(fileName);
  return `${name} (${attempt})${ext}`;
};

const MAX_ATTEMPTS = 10_000;

/**
 * Copies src into destDir under fileName without ever overwriting an existing file: when the name
 * is taken it tries "name (1).ext", "name (2).ext", ... The check and the write are one atomic step
 * (COPYFILE_EXCL), so concurrent jobs cannot claim the same name. Copy (not rename) because the
 * work dir and the output dir are usually on different filesystems. Returns the name used.
 */
export async function copyToUniquePath(
  src: string,
  destDir: string,
  fileName: string,
): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const candidate = numberedName(fileName, attempt);
    try {
      await copyFile(src, join(destDir, candidate), constants.COPYFILE_EXCL);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }
  }
  throw new Error(`No free file name for ${fileName} in ${destDir}`);
}

/** Like copyToUniquePath, then removes src. */
export async function moveToUniquePath(
  src: string,
  destDir: string,
  fileName: string,
): Promise<string> {
  const used = await copyToUniquePath(src, destDir, fileName);
  await rm(src, { force: true });
  return used;
}
