import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  chunks,
  findOutputFiles,
  getAllInputs,
  getAllTargets,
  getPossibleTargets,
  handleConvert,
  mainConverter,
  outputFileName,
  parseFileName,
} from "../../src/converters/main";
import { properties as libreofficeProperties } from "../../src/converters/libreoffice";
import { captureConsole } from "./helpers/converters";

const testRoot = mkdtempSync(join(tmpdir(), "convertx-main-test-"));

const vcard = (fullName: string) => `BEGIN:VCARD\nFN:${fullName}\nEND:VCARD\n`;

let caseCounter = 0;
let uploadsDir: string;
let outputDir: string;
let workDir: string;
let output: ReturnType<typeof captureConsole>;

beforeEach(() => {
  const caseDir = join(testRoot, `case-${caseCounter++}`);
  uploadsDir = `${join(caseDir, "uploads")}/`;
  outputDir = `${join(caseDir, "output")}/`;
  workDir = join(caseDir, "work");
  mkdirSync(uploadsDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });
  output = captureConsole();
});

afterEach(() => {
  output.restore();
});

// removes the temp directory with the uploads and outputs after all tests finish
afterAll(() => {
  rmSync(testRoot, { recursive: true, force: true });
});

describe("converter registry", () => {
  test("getPossibleTargets lists the targets of every converter for an input type", () => {
    expect(getPossibleTargets("vcf")).toEqual({ vcf: ["csv"] });
  });

  test("getPossibleTargets normalizes the input type", () => {
    expect(getPossibleTargets("VCF")).toEqual({ vcf: ["csv"] });
    expect(Object.keys(getPossibleTargets("jpeg")).length).toBeGreaterThan(0);
    expect(getPossibleTargets("JPG")).toEqual(getPossibleTargets("jpeg"));
    expect(getPossibleTargets("htm")).toEqual(getPossibleTargets("html"));
  });

  test("getPossibleTargets returns an empty object for unknown input types", () => {
    expect(getPossibleTargets("xyz123")).toEqual({});
  });

  test("parseFileName resolves compound extensions registered by converters", () => {
    expect(parseFileName("scan.nii.gz")).toEqual({ filetype: "nii.gz", stem: "scan" });
    expect(parseFileName("scan.NII.GZ")).toEqual({ filetype: "NII.GZ", stem: "scan" });
    expect(parseFileName("scan.hdr.gz")).toEqual({ filetype: "hdr.gz", stem: "scan" });
    expect(parseFileName("call.3cx.wav")).toEqual({ filetype: "3cx.wav", stem: "call" });
    expect(getPossibleTargets(parseFileName("scan.nii.gz").filetype)).toEqual(
      getPossibleTargets("nii.gz"),
    );
    expect(Object.keys(getPossibleTargets("3cx.wav"))).toContain("ffmpeg");
  });

  test("parseFileName falls back to the last segment for unregistered extensions", () => {
    expect(parseFileName("photo.JPG")).toEqual({ filetype: "JPG", stem: "photo" });
    expect(parseFileName("archive.tar.gz")).toEqual({ filetype: "gz", stem: "archive.tar" });
    expect(parseFileName("vcf.backup.vcf")).toEqual({ filetype: "vcf", stem: "vcf.backup" });
    expect(parseFileName("noextfile")).toEqual({ filetype: "", stem: "noextfile" });
  });

  test("getAllTargets has an entry for every registered converter", () => {
    expect(Object.keys(getAllTargets()).sort()).toEqual([
      "assimp",
      "calibre",
      "dasel",
      "djvu",
      "dvisvgm",
      "ffmpeg",
      "graphicsmagick",
      "imagemagick",
      "inkscape",
      "libheif",
      "libjxl",
      "libreoffice",
      "markitDown",
      "msgconvert",
      "ocr",
      "oxidocs",
      "pandoc",
      "pdfpages",
      "pdfslides",
      "pdftops",
      "potrace",
      "rendered",
      "resvg",
      "smart",
      "vcf",
      "vips",
      "vtracer",
      "xelatex",
    ]);
  });

  test("getAllTargets merges the targets of all categories of a converter", () => {
    const allTargets = getAllTargets();

    expect(allTargets.vcf).toEqual(["csv"]);
    expect(allTargets.libjxl).toEqual([
      "apng",
      "exr",
      "jpeg",
      "pam",
      "pfm",
      "pgm",
      "pgx",
      "png",
      "ppm",
      "jxl",
    ]);
  });

  test("getAllInputs merges the inputs of all categories of a converter", () => {
    expect(getAllInputs("vcf")).toEqual(["vcf"]);
    expect(getAllInputs("libjxl")).toEqual([
      "jxl",
      "apng",
      "exr",
      "gif",
      "jpeg",
      "pam",
      "pfm",
      "pgm",
      "pgx",
      "png",
      "ppm",
    ]);
  });

  test("getAllInputs returns an empty list for unknown converters", () => {
    expect(getAllInputs("doesnotexist")).toEqual([]);
  });

  test("listing all targets and inputs does not leak formats across categories", () => {
    expect(getPossibleTargets("docx").libreoffice).not.toContain("xlsx");
    expect(getPossibleTargets("jxl").libjxl).not.toContain("jxl");
    expect(libreofficeProperties.from.text).not.toContain("xlsx");
    expect(libreofficeProperties.to.text).not.toContain("xlsm");

    // ffmpeg categories
    const pngTargets = getPossibleTargets("png").ffmpeg ?? [];
    expect(pngTargets).toContain("jpg");
    expect(pngTargets).toContain("webp");
    expect(pngTargets).toContain("gif");
    expect(pngTargets).not.toContain("mp3");
    expect(pngTargets).not.toContain("wav");
    expect(pngTargets).not.toContain("srt");
    expect(pngTargets).not.toContain("vtt");

    const mp3Targets = getPossibleTargets("mp3").ffmpeg ?? [];
    expect(mp3Targets).toContain("flac");
    expect(mp3Targets).toContain("wav");
    expect(mp3Targets).toContain("png");
    expect(mp3Targets).toContain("jpg");
    expect(mp3Targets).toContain("mp4");
    expect(mp3Targets).toContain("mkv");
    expect(mp3Targets).not.toContain("srt");
    expect(mp3Targets).not.toContain("vtt");

    const srtTargets = getPossibleTargets("srt").ffmpeg ?? [];
    expect(srtTargets).toContain("vtt");
    expect(srtTargets).toContain("ass");
    expect(srtTargets).not.toContain("png");
    expect(srtTargets).not.toContain("mp3");
    expect(srtTargets).not.toContain("mp4");
  });
});

describe("chunks", () => {
  test("chunks with size 0 returns entire array as single chunk", () => {
    expect(chunks([1, 2, 3, 4, 5], 0)).toEqual([[1, 2, 3, 4, 5]]);
  });

  test("chunks with negative size returns entire array as single chunk", () => {
    expect(chunks(["a", "b", "c"], -1)).toEqual([["a", "b", "c"]]);
  });

  test("chunks with size larger than array returns single chunk", () => {
    expect(chunks([1, 2], 10)).toEqual([[1, 2]]);
  });

  test("chunks with exact division returns equal-sized chunks", () => {
    expect(chunks([1, 2, 3, 4, 5, 6], 2)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
  });

  test("chunks puts the remainder into a smaller last chunk", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  test("chunks of an empty array is empty", () => {
    expect(chunks([], 3)).toEqual([]);
  });
});

describe("mainConverter", () => {
  test("returns 'File type not supported' for unsupported combination", async () => {
    expect(await mainConverter("test.xyz", "xyz", "abc", "out.abc")).toBe(
      "File type not supported",
    );
    expect(output.logs).toContain("No available converter supports converting from xyz to abc.");
  });

  test("returns 'File type not supported' for an unknown converter name", async () => {
    const inputPath = `${uploadsDir}contact.vcf`;
    await writeFile(inputPath, vcard("Jane Roe"));

    expect(
      await mainConverter(inputPath, "vcf", "csv", `${outputDir}contact.csv`, {}, "doesnotexist"),
    ).toBe("File type not supported");
  });

  test("auto-discovers converter when not specified", async () => {
    const inputPath = `${uploadsDir}test.vcf`;
    const outPath = `${outputDir}test.csv`;
    await writeFile(inputPath, vcard("Discover Test"));

    expect(await mainConverter(inputPath, "vcf", "csv", outPath)).toBe("Done");
    expect(await readFile(outPath, "utf-8")).toContain("Discover Test");
  });

  test("normalizes the input type before discovering a converter", async () => {
    const inputPath = `${uploadsDir}test.VCF`;
    const outPath = `${outputDir}test.csv`;
    await writeFile(inputPath, vcard("Upper Case"));

    expect(await mainConverter(inputPath, "VCF", "csv", outPath)).toBe("Done");
  });

  test("returns 'Failed, check logs' when converter throws", async () => {
    expect(
      await mainConverter(`${uploadsDir}missing.vcf`, "vcf", "csv", "out.csv", undefined, "vcf"),
    ).toBe("Failed, check logs");
    expect(output.errors.join("\n")).toContain("using vcf");
  });

  test("returns the message of a ConverterError, for the user", async () => {
    const before = process.env.OLLAMA_URL;
    // nothing listens on port 1: the smart converter cannot reach Ollama
    process.env.OLLAMA_URL = "http://127.0.0.1:1";
    try {
      expect(
        await mainConverter(`${uploadsDir}slides.pdf`, "pdf", "markdown", "out.md", {}, "smart"),
      ).toBe("Failed: Ollama tidak bisa dihubungi di http://127.0.0.1:1. Jalankan Ollama dulu.");
    } finally {
      if (before === undefined) delete process.env.OLLAMA_URL;
      else process.env.OLLAMA_URL = before;
    }
  });

  test.each([
    ["msgconvert", "mail.eml", "eml", "msg"],
    ["calibre", "news.recipe", "recipe", "epub"],
  ])(
    "returns 'Failed, check logs' when %s refuses the conversion",
    async (converterName, fileName, fileType, convertTo) => {
      expect(
        await mainConverter(
          `${uploadsDir}${fileName}`,
          fileType,
          convertTo,
          `${outputDir}out.${convertTo}`,
          {},
          converterName,
        ),
      ).toBe("Failed, check logs");
      expect(output.errors.join("\n")).toContain(`using ${converterName}`);
    },
  );

  test("logs the name of the auto-discovered converter", async () => {
    const inputPath = `${uploadsDir}named.vcf`;
    await writeFile(inputPath, vcard("Named"));

    await mainConverter(inputPath, "vcf", "csv", `${outputDir}named.csv`);

    expect(output.logs.join("\n")).toContain("successfully using vcf");
  });

  test("auto-discovery prefers the first registered converter", async () => {
    await mainConverter(`${uploadsDir}missing.emf`, "emf", "png", `${outputDir}missing.png`);

    expect(output.errors.join("\n")).toContain("using inkscape");
  });

  test("auto-discovery matches normalized target aliases against declared converter targets", async () => {
    await mainConverter(`${uploadsDir}missing.emf`, "emf", "latex", `${outputDir}missing.tex`);

    expect(output.errors.join("\n")).toContain("using inkscape");
  });
});

describe("outputFileName", () => {
  test.each([
    ["contact.vcf", "csv", "contact.csv"],
    ["vcf.backup.vcf", "csv", "vcf.backup.csv"],
    ["CONTACT.VCF", "csv", "CONTACT.csv"],
    ["noextfile", "csv", "noextfile.csv"],
    [".bashrc", "csv", ".bashrc.csv"],
    ["scan.nii.gz", "png", "scan.png"],
    ["photo.JPG", "jpeg", "photo.jpg"],
    ["photo.JPG", "markdown_strict", "photo.md"],
    ["photo.JPG", "glb2", "photo.glb"],
    ["photo.JPG", "stlb", "photo.stl"],
    ["photo.JPG", "3cx.wav", "photo.3cx.wav"],
  ])("%s → %s is named %s", (fileName, convertTo, expected) => {
    expect(outputFileName(fileName, convertTo)).toBe(expected);
  });
});

describe("findOutputFiles", () => {
  test("picks the target and its numbered siblings in numeric order", () => {
    const entries = [
      "doc-1.csv",
      "doc-2.csv",
      "doc-10.csv",
      "doc.csv",
      // none of these belong to doc.csv
      "doc-.csv",
      "doc-a.csv",
      "doc-1.txt",
      "mydoc-1.csv",
      "other-1.csv",
      "doc.log",
    ];
    expect(findOutputFiles(entries, "/work/file-x/doc.csv")).toEqual([
      "doc-1.csv",
      "doc-2.csv",
      "doc-10.csv",
      "doc.csv",
    ]);
  });

  test("returns nothing when the converter wrote nothing", () => {
    expect(findOutputFiles([], "/work/doc.csv")).toEqual([]);
  });
});

describe("handleConvert", () => {
  const writeInputs = async (names: string[]) => {
    for (const name of names) {
      await writeFile(`${uploadsDir}${name}`, vcard(`Contact ${name}`));
    }
    return names.map((name) => `${uploadsDir}${name}`);
  };

  test("converts every file into outputDir and reports each one", async () => {
    const inputPaths = await writeInputs(["a.vcf", "b.vcf", "c.vcf"]);
    const reported: string[] = [];

    const results = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "csv",
      converterName: "vcf",
      onFileDone: (r) => reported.push(r.outputs[0] ?? ""),
    });

    expect(results).toEqual([
      { input: `${uploadsDir}a.vcf`, outputs: ["a.csv"], status: "Done" },
      { input: `${uploadsDir}b.vcf`, outputs: ["b.csv"], status: "Done" },
      { input: `${uploadsDir}c.vcf`, outputs: ["c.csv"], status: "Done" },
    ]);
    expect(reported.sort()).toEqual(["a.csv", "b.csv", "c.csv"]);
    expect(await readFile(`${outputDir}a.csv`, "utf-8")).toBe(`Full Name\n"Contact a.vcf"`);
  });

  test("auto-discovers the converter when none is given", async () => {
    const inputPaths = await writeInputs(["auto.vcf"]);

    const [result] = await handleConvert({ inputPaths, outputDir, workDir, convertTo: "csv" });

    expect(result).toEqual({ input: inputPaths[0]!, outputs: ["auto.csv"], status: "Done" });
  });

  test("never overwrites an existing file in outputDir", async () => {
    await writeFile(`${outputDir}contact.csv`, "keep me");
    await writeFile(`${outputDir}contact (1).csv`, "keep me too");
    const inputPaths = await writeInputs(["contact.vcf"]);

    const [result] = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "csv",
      converterName: "vcf",
    });

    expect(result?.outputs).toEqual(["contact (2).csv"]);
    expect(await readFile(`${outputDir}contact.csv`, "utf-8")).toBe("keep me");
    expect(await readFile(`${outputDir}contact (1).csv`, "utf-8")).toBe("keep me too");
    expect(await readFile(`${outputDir}contact (2).csv`, "utf-8")).toContain("contact.vcf");
  });

  test("gives inputs that map to the same output name distinct names", async () => {
    mkdirSync(`${uploadsDir}other`, { recursive: true });
    await writeFile(`${uploadsDir}same.vcf`, vcard("First"));
    await writeFile(`${uploadsDir}other/same.vcf`, vcard("Second"));

    const results = await handleConvert({
      inputPaths: [`${uploadsDir}same.vcf`, `${uploadsDir}other/same.vcf`],
      outputDir,
      workDir,
      convertTo: "csv",
      converterName: "vcf",
    });

    expect(results.flatMap((r) => r.outputs).sort()).toEqual(["same (1).csv", "same.csv"]);
  });

  test("reports the status and writes nothing when no converter supports it", async () => {
    await writeFile(`${uploadsDir}dummy.xyz123`, "dummy content");

    const [result] = await handleConvert({
      inputPaths: [`${uploadsDir}dummy.xyz123`],
      outputDir,
      workDir,
      convertTo: "pdf",
    });

    expect(result).toEqual({
      input: `${uploadsDir}dummy.xyz123`,
      outputs: [],
      status: "File type not supported",
    });
    expect(readdirSync(outputDir)).toEqual([]);
  });

  test("reports a failed conversion without throwing", async () => {
    const [result] = await handleConvert({
      inputPaths: [`${uploadsDir}missing.vcf`],
      outputDir,
      workDir,
      convertTo: "csv",
      converterName: "vcf",
    });

    expect(result).toEqual({
      input: `${uploadsDir}missing.vcf`,
      outputs: [],
      status: "Failed, check logs",
    });
  });

  test("creates missing output and work folders and leaves no work files behind", async () => {
    const inputPaths = await writeInputs(["fresh.vcf"]);
    const freshOutput = join(testRoot, `fresh-out-${caseCounter}`);

    await handleConvert({
      inputPaths,
      outputDir: freshOutput,
      workDir,
      convertTo: "csv",
      converterName: "vcf",
    });

    expect(existsSync(join(freshOutput, "fresh.csv"))).toBe(true);
    expect(readdirSync(workDir)).toEqual([]);
  });

  test("keeps the input files", async () => {
    const inputPaths = await writeInputs(["stay.vcf"]);

    await handleConvert({ inputPaths, outputDir, workDir, convertTo: "csv" });

    expect(existsSync(inputPaths[0]!)).toBe(true);
  });

  test("moves nothing to outputDir when the conversion fails, even a half-written file", async () => {
    const inputPaths = await writeInputs(["song.mp3"]);

    const [result] = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "mp4",
      // like ffmpeg: creates the target, then fails
      convertFile: async (_input, _type, _to, targetPath) => {
        await writeFile(targetPath, "partial");
        return "Failed, check logs";
      },
    });

    expect(result).toEqual({ input: inputPaths[0]!, outputs: [], status: "Failed, check logs" });
    expect(readdirSync(outputDir)).toEqual([]);
    expect(readdirSync(workDir)).toEqual([]);
  });

  test("moves nothing when the converter fails with a message for the user", async () => {
    const inputPaths = await writeInputs(["slides.pdf"]);

    const [result] = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "md",
      convertFile: async (_input, _type, _to, targetPath) => {
        await writeFile(targetPath, "partial");
        return "Failed: Jalankan Ollama dulu.";
      },
    });

    expect(result?.status).toBe("Failed: Jalankan Ollama dulu.");
    expect(result?.outputs).toEqual([]);
    expect(readdirSync(outputDir)).toEqual([]);
  });

  test("reports an empty output as a failure and moves nothing", async () => {
    const inputPaths = await writeInputs(["song.mp3"]);

    const [result] = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "mp4",
      convertFile: async (_input, _type, _to, targetPath) => {
        await writeFile(targetPath, "");
        return "Done";
      },
    });

    expect(result).toEqual({
      input: inputPaths[0]!,
      outputs: [],
      status: "Converter produced an empty file",
    });
    expect(readdirSync(outputDir)).toEqual([]);
  });

  test("of several pages, moves only the ones that are not empty", async () => {
    const inputPaths = await writeInputs(["doc.pdf"]);

    const [result] = await handleConvert({
      inputPaths,
      outputDir,
      workDir,
      convertTo: "png",
      convertFile: async (_input, _type, _to, targetPath) => {
        const base = targetPath.replace(/\.png$/, "");
        await writeFile(`${base}-1.png`, "page 1");
        await writeFile(`${base}-2.png`, "");
        return "Done";
      },
    });

    expect(result?.outputs).toEqual(["doc-1.png"]);
    expect(readdirSync(outputDir)).toEqual(["doc-1.png"]);
  });
});
