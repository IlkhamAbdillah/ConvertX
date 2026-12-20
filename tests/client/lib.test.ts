import { describe, expect, test } from "bun:test";

import {
  commonTargets,
  extensionKey,
  filterOptions,
  formatBytes,
  joinLabel,
} from "../../public/lib";

describe("commonTargets", () => {
  test("is empty without files", () => {
    expect(commonTargets([])).toEqual([]);
  });

  test("for one file lists every converter with its targets, in server order", () => {
    expect(commonTargets([{ vips: ["png", "jpeg"], ffmpeg: ["gif"] }])).toEqual([
      { converter: "vips", targets: ["png", "jpeg"] },
      { converter: "ffmpeg", targets: ["gif"] },
    ]);
  });

  test("keeps only converters and targets that work for all files", () => {
    expect(
      commonTargets([
        { vips: ["png", "jpeg", "webp"], ffmpeg: ["gif"], inkscape: ["svg"] },
        { vips: ["jpeg", "webp", "avif"], ffmpeg: ["mp4"] },
      ]),
    ).toEqual([{ converter: "vips", targets: ["jpeg", "webp"] }]);
  });
});

describe("filterOptions", () => {
  const options = [
    { converter: "vips", targets: ["png", "jpeg"] },
    { converter: "imagemagick", targets: ["png", "pdf"] },
  ];

  test("returns everything for an empty query", () => {
    expect(filterOptions(options, "  ")).toBe(options);
  });

  test("matches targets case-insensitively", () => {
    expect(filterOptions(options, "PD")).toEqual([{ converter: "imagemagick", targets: ["pdf"] }]);
  });

  test("a converter name match keeps all its targets", () => {
    expect(filterOptions(options, "vips")).toEqual([options[0]]);
  });
});

describe("extensionKey", () => {
  test.each([
    ["photo.JPG", "jpg"],
    ["scan.nii.gz", "nii.gz"],
    ["my.holiday.photo.png", "photo.png"],
    ["noext", ""],
    [".bashrc", ""],
  ])("%p → %p", (name, key) => {
    expect(extensionKey(name)).toBe(key);
  });
});

describe("formatBytes", () => {
  test.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1536, "1.5 KB"],
    [10 * 1024 * 1024, "10 MB"],
    [3.2 * 1024 ** 3, "3.2 GB"],
  ])("%p → %p", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe("joinLabel", () => {
  test("uses backslashes for Windows paths", () => {
    expect(joinLabel("C:\\Users\\ilham\\Downloads", "a.mp3")).toBe(
      "C:\\Users\\ilham\\Downloads\\a.mp3",
    );
    expect(joinLabel("C:\\Out\\", "a.mp3")).toBe("C:\\Out\\a.mp3");
  });

  test("uses slashes for POSIX paths", () => {
    expect(joinLabel("/out/convert", "a.png")).toBe("/out/convert/a.png");
  });
});
