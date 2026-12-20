import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { copyToUniquePath, moveToUniquePath, numberedName } from "../../src/helpers/uniquePath";

const root = mkdtempSync(join(tmpdir(), "convertx-unique-"));
let n = 0;
const freshDirs = () => {
  const base = join(root, `case-${n++}`);
  const src = join(base, "src");
  const dest = join(base, "dest");
  for (const dir of [src, dest]) {
    mkdirSync(dir, { recursive: true });
  }
  return { src, dest };
};

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("numberedName", () => {
  test.each([
    ["photo.png", 0, "photo.png"],
    ["photo.png", 1, "photo (1).png"],
    ["photo.png", 12, "photo (12).png"],
    ["archive.tar.gz", 1, "archive.tar (1).gz"],
    ["noext", 2, "noext (2)"],
    [".bashrc", 1, ".bashrc (1)"],
  ])("%s attempt %d → %s", (name, attempt, expected) => {
    expect(numberedName(name, attempt)).toBe(expected);
  });
});

describe("copyToUniquePath", () => {
  test("uses the name as is when it is free", async () => {
    const { src, dest } = freshDirs();
    writeFileSync(join(src, "a.txt"), "new");

    expect(await copyToUniquePath(join(src, "a.txt"), dest, "a.txt")).toBe("a.txt");
    expect(readFileSync(join(dest, "a.txt"), "utf8")).toBe("new");
    expect(existsSync(join(src, "a.txt"))).toBe(true);
  });

  test("skips taken names and never overwrites", async () => {
    const { src, dest } = freshDirs();
    writeFileSync(join(src, "a.txt"), "new");
    writeFileSync(join(dest, "a.txt"), "old");
    writeFileSync(join(dest, "a (1).txt"), "old 1");

    expect(await copyToUniquePath(join(src, "a.txt"), dest, "a.txt")).toBe("a (2).txt");
    expect(readFileSync(join(dest, "a.txt"), "utf8")).toBe("old");
    expect(readFileSync(join(dest, "a (1).txt"), "utf8")).toBe("old 1");
    expect(readFileSync(join(dest, "a (2).txt"), "utf8")).toBe("new");
  });

  test("concurrent copies of the same name all get distinct names", async () => {
    const { src, dest } = freshDirs();
    writeFileSync(join(src, "a.txt"), "x");

    const names = await Promise.all(
      Array.from({ length: 5 }, () => copyToUniquePath(join(src, "a.txt"), dest, "a.txt")),
    );

    expect(new Set(names).size).toBe(5);
  });

  test("rethrows errors other than a taken name", async () => {
    const { dest } = freshDirs();

    await expect(copyToUniquePath(join(root, "missing"), dest, "a.txt")).rejects.toThrow(/ENOENT/);
  });
});

describe("moveToUniquePath", () => {
  test("removes the source after copying", async () => {
    const { src, dest } = freshDirs();
    writeFileSync(join(src, "a.txt"), "moved");

    expect(await moveToUniquePath(join(src, "a.txt"), dest, "a.txt")).toBe("a.txt");
    expect(existsSync(join(src, "a.txt"))).toBe(false);
    expect(readFileSync(join(dest, "a.txt"), "utf8")).toBe("moved");
  });
});
