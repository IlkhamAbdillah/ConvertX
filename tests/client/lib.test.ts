import {
  extensionKey,
  filterTargets,
  formatBytes,
  joinLabel,
  preferEngines,
  sizeChange,
  splitPopular,
  supports,
  targetOptions,
} from "../../public/lib";

describe("targetOptions", () => {
  test("is empty for an unsupported file", () => {
    expect(targetOptions({})).toEqual([]);
  });

  test("merges a format offered by several converters, keeping server order", () => {
    expect(
      targetOptions({
        calibre: ["docx", "epub"],
        libreoffice: ["docx", "odt"],
      }),
    ).toEqual([
      {
        key: "docx",
        label: "docx",
        engines: [
          { converter: "calibre", target: "docx" },
          { converter: "libreoffice", target: "docx" },
        ],
      },
      { key: "epub", label: "epub", engines: [{ converter: "calibre", target: "epub" }] },
      { key: "odt", label: "odt", engines: [{ converter: "libreoffice", target: "odt" }] },
    ]);
  });

  test("treats spellings of one format as one option, labelled the familiar way", () => {
    const [jpeg, md] = targetOptions({
      vips: ["jpeg"],
      imagemagick: ["jpg"],
      pandoc: ["markdown"],
    });
    expect(jpeg).toEqual({
      key: "jpeg",
      label: "jpg",
      engines: [
        { converter: "vips", target: "jpeg" },
        { converter: "imagemagick", target: "jpg" },
      ],
    });
    expect(md?.label).toBe("md");
  });

  test("keeps variants that are different formats apart", () => {
    expect(targetOptions({ pandoc: ["markdown", "markdown_strict"] }).map((o) => o.key)).toEqual([
      "markdown",
      "markdown_strict",
    ]);
  });
});

describe("preferEngines", () => {
  test("moves preferred converters to the front, otherwise keeps server order", () => {
    const [webm] = preferEngines(
      targetOptions({ imagemagick: ["webm"], vips: ["webm"], ffmpeg: ["webm"] }),
      ["ffmpeg"],
    );
    expect(webm?.engines.map((e) => e.converter)).toEqual(["ffmpeg", "imagemagick", "vips"]);
  });
});

describe("splitPopular", () => {
  const options = targetOptions({ x: ["tiff", "png", "bmp", "avif", "jpeg"] });

  test("popular formats come in the category's order, the rest alphabetically", () => {
    const { popular, others } = splitPopular(options, ["png", "jpeg", "webp"]);
    expect(popular.map((o) => o.key)).toEqual(["png", "jpeg"]);
    expect(others.map((o) => o.key)).toEqual(["avif", "bmp", "tiff"]);
  });
});

describe("filterTargets", () => {
  const options = targetOptions({ x: ["png", "jpeg", "pdf"] });

  test("returns everything for an empty query", () => {
    expect(filterTargets(options, "  ")).toBe(options);
  });

  test("matches label or key, case-insensitively", () => {
    expect(filterTargets(options, "JP").map((o) => o.label)).toEqual(["jpg"]);
    expect(filterTargets(options, "jpeg").map((o) => o.label)).toEqual(["jpg"]);
  });
});

describe("supports", () => {
  test("checks converter and normalized format", () => {
    const map = { imagemagick: ["jpg", "png"] };
    expect(supports(map, "imagemagick", "jpeg")).toBe(true);
    expect(supports(map, "vips", "jpeg")).toBe(false);
    expect(supports(map, "imagemagick", "webp")).toBe(false);
  });
});

describe("sizeChange", () => {
  test.each([
    [1000, 280, "−72%"],
    [1000, 1150, "+15%"],
    [1000, 1001, "±0%"],
    [0, 10, ""],
  ])("%p → %p = %p", (before, after, text) => {
    expect(sizeChange(before, after)).toBe(text);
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
