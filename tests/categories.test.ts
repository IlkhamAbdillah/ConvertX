import { describe, expect, test } from "bun:test";

import {
  CATEGORIES,
  categoryOf,
  contentTypeFor,
  extensionOf,
  nativePreview,
  preferredEngines,
  renderedPreview,
} from "../src/categories";
import { getAllInputs, getAllTargets } from "../src/converters/main";
import { normalizeFiletype } from "../src/helpers/normalizeFiletype";

describe("categoryOf", () => {
  test.each([
    ["Laporan.DOCX", "dokumen"],
    ["scan.pdf", "dokumen"],
    ["slides.pptx", "dokumen"],
    ["buku.epub", "dokumen"],
    ["foto.HEIC", "gambar"],
    ["logo.svg", "gambar"],
    ["lagu.flac", "audio"],
    ["klip.mkv", "video"],
    ["config.yaml", "data"],
    ["tabel.csv", "data"],
    ["model.stl", "lainnya"],
    ["kontak.vcf", "lainnya"],
    ["tanpa-ekstensi", "lainnya"],
  ])("%p → %p", (name, category) => {
    expect(categoryOf(name)).toBe(category);
  });

  test("no extension is in two categories", () => {
    const seen = new Map<string, string>();
    for (const category of CATEGORIES) {
      for (const ext of category.extensions) {
        expect(seen.get(ext)).toBeUndefined();
        seen.set(ext, category.id);
      }
    }
  });

  test("every category except 'lainnya' only lists formats some converter reads", () => {
    const inputs = new Set(Object.keys(getAllTargets()).flatMap((c) => getAllInputs(c)));
    for (const category of CATEGORIES) {
      for (const ext of category.extensions) {
        // "md", "jfif" etc. reach the converters through normalizeFiletype
        if (!inputs.has(ext) && !inputs.has(normalizeFiletype(ext))) {
          throw new Error(`${category.id}: no converter reads .${ext}`);
        }
      }
    }
  });
});

describe("extensionOf", () => {
  test.each([
    ["a.b.PNG", "png"],
    [".bashrc", ""],
    ["noext", ""],
  ])("%p → %p", (name, ext) => {
    expect(extensionOf(name)).toBe(ext);
  });
});

describe("nativePreview and contentTypeFor", () => {
  test.each([
    ["a.pdf", "pdf", "application/pdf"],
    ["a.jpg", "image", "image/jpeg"],
    ["a.svg", "image", "image/svg+xml"],
    ["a.mp3", "audio", "audio/mpeg"],
    ["a.mp4", "video", "video/mp4"],
    ["a.json", "text", "text/plain; charset=utf-8"],
    ["a.html", "html", "text/plain; charset=utf-8"],
    ["a.docx", undefined, undefined],
    ["a.heic", undefined, undefined],
  ])("%p → %p, %p", (name, kind, type) => {
    expect(nativePreview(name)).toBe(kind as never);
    expect(contentTypeFor(name)).toBe(type as never);
  });
});

describe("preferredEngines", () => {
  test.each([
    ["a.docx", ["libreoffice"]],
    ["a.epub", ["calibre"]],
    ["catatan.md", ["rendered"]],
    ["makalah.tex", ["rendered"]],
    ["a.mp4", ["ffmpeg"]],
    ["a.wav", ["ffmpeg"]],
    ["a.png", ["vips", "imagemagick"]],
    ["a.pdf", []],
  ])("%p → %p", (name, engines) => {
    expect(preferredEngines(name)).toEqual(engines);
  });
});

describe("renderedPreview", () => {
  test.each([
    ["a.md", "markdown"],
    ["a.MARKDOWN", "markdown"],
    ["a.tex", "latex"],
    ["a.latex", "latex"],
    ["a.txt", undefined],
  ])("%p → %p", (name, kind) => {
    expect(renderedPreview(name)).toBe(kind as never);
  });
});
