import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Elysia } from "elysia";

import { convertApi } from "../../src/api/convert";
import { filesApi } from "../../src/api/files";
import { jobsApi } from "../../src/api/jobs";
import type { handleConvert } from "../../src/converters/main";
import { parseRange } from "../../src/helpers/serveFile";
import { type Job, JobStore } from "../../src/jobs";
import { PreviewCache, previewPlan } from "../../src/preview";
import { latexErrors, type Run } from "../../src/render";
import { type Upload, UploadStore } from "../../src/uploads";

const root = mkdtempSync(join(tmpdir(), "convertx-files-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const vcard = (name: string) =>
  new File([`BEGIN:VCARD\nFN:${name}\nEND:VCARD\n`], `${name}.vcf`, { type: "text/vcard" });

const upload = (app: { handle: (r: Request) => Promise<Response> }, ...files: File[]) => {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  return app.handle(new Request("http://localhost/api/uploads", { method: "POST", body: form }));
};

describe("uploads API", () => {
  const uploads = new UploadStore(join(root, "uploads"));
  const app = new Elysia().use(filesApi({ uploads }));

  test("stores files with a sanitized name and a category", async () => {
    const res = await upload(
      app,
      new File(["hello"], "../notes.txt"),
      new File([new Uint8Array([1, 2, 3])], "song.mp3"),
    );
    expect(res.status).toBe(200);
    const [notes, song] = (await res.json()) as Upload[];
    expect(notes).toMatchObject({ name: "..notes.txt", size: 5, category: "document" });
    expect(song).toMatchObject({ name: "song.mp3", size: 3, category: "audio" });

    const listed = (await (
      await app.handle(new Request("http://localhost/api/uploads?category=audio"))
    ).json()) as Upload[];
    expect(listed.map((u) => u.id)).toEqual([song!.id]);
  });

  test("rejects an unknown category", async () => {
    const res = await app.handle(new Request("http://localhost/api/uploads?category=x"));
    expect(res.status).toBe(400);
  });

  test("serves text as plain text that cannot run, with ranges", async () => {
    const [page] = (await (
      await upload(app, new File(["<script>alert(1)</script>"], "page.html"))
    ).json()) as Upload[];
    const res = await app.handle(new Request(`http://localhost/api/uploads/${page!.id}/file`));
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("<script>alert(1)</script>");

    const part = await app.handle(
      new Request(`http://localhost/api/uploads/${page!.id}/file`, {
        headers: { range: "bytes=0-7" },
      }),
    );
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-7/25");
    expect(await part.text()).toBe("<script>");
  });

  test("formats a browser cannot show are downloads", async () => {
    const [doc] = (await (await upload(app, new File(["x"], "a.docx"))).json()) as Upload[];
    const res = await app.handle(new Request(`http://localhost/api/uploads/${doc!.id}/file`));
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toStartWith("attachment;");
  });

  test("PDFs are not sandboxed (Chromium would refuse to show them)", async () => {
    const [pdf] = (await (await upload(app, new File(["%PDF"], "a.pdf"))).json()) as Upload[];
    const res = await app.handle(new Request(`http://localhost/api/uploads/${pdf!.id}/file`));
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-security-policy")).toBeNull();
  });

  test("delete removes the file", async () => {
    const [file] = (await (await upload(app, new File(["x"], "gone.txt"))).json()) as Upload[];
    const url = `http://localhost/api/uploads/${file!.id}`;
    expect((await app.handle(new Request(url, { method: "DELETE" }))).status).toBe(200);
    expect((await app.handle(new Request(`${url}/file`))).status).toBe(404);
    expect((await app.handle(new Request(url, { method: "DELETE" }))).status).toBe(404);
  });

  test("audio has no server preview", async () => {
    const res = await app.handle(
      new Request(`http://localhost/api/uploads/${uploads.list("audio")[0]!.id}/preview`),
    );
    expect(res.status).toBe(415);
  });
});

describe("UploadStore", () => {
  test("drops the oldest uploads beyond the limit", async () => {
    const store = new UploadStore(join(root, "limited"), 2);
    const a = await store.add(new File(["a"], "a.txt"));
    await store.add(new File(["b"], "b.txt"));
    await store.add(new File(["c"], "c.txt"));
    expect(store.list().map((u) => u.name)).toEqual(["b.txt", "c.txt"]);
    expect(await Bun.file(store.path(a)).exists()).toBe(false);
  });

  test("forgets uploads older than maxAge", async () => {
    const store = new UploadStore(join(root, "aged"), 10, 0);
    await store.add(new File(["a"], "a.txt"));
    await Bun.sleep(2);
    await store.add(new File(["b"], "b.txt"));
    expect(store.list().map((u) => u.name)).toEqual(["b.txt"]);
  });
});

describe("converting uploads and serving the results", () => {
  // the default (global) stores, as the server uses them
  const app = new Elysia().use(filesApi()).use(convertApi).use(jobsApi);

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

  const convert = (body: unknown) =>
    app.handle(
      new Request("http://localhost/api/uploads/convert", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  test("converts uploads, remembers them per file, and keeps them for another run", async () => {
    const added = (await (await upload(app, vcard("Ann"), vcard("Bob"))).json()) as Upload[];
    const ids = added.map((u) => u.id);
    const res = await convert({ uploads: ids, target: "csv", converter: "vcf" });
    expect(res.status).toBe(200);
    const job = await waitForFinish(((await res.json()) as { jobId: string }).jobId);
    expect(job.status).toBe("done");
    expect(job.files.map((f) => f.uploadId)).toEqual(ids);

    const name = job.files[0]!.outputs[0]!;
    const file = await app.handle(
      new Request(`http://localhost/api/jobs/${job.id}/files/${encodeURIComponent(name)}`),
    );
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await file.text()).toContain("Ann");

    // the upload is still there
    const again = await convert({ uploads: [ids[0]], target: "csv", converter: "vcf" });
    expect((await waitForFinish(((await again.json()) as { jobId: string }).jobId)).status).toBe(
      "done",
    );
  });

  test("serves only files the job wrote", async () => {
    const [ann] = (await (await upload(app, vcard("Cy"))).json()) as Upload[];
    const res = await convert({ uploads: [ann!.id], target: "csv", converter: "vcf" });
    const job = await waitForFinish(((await res.json()) as { jobId: string }).jobId);
    for (const name of ["other.csv", "..%2F..%2Fetc%2Fpasswd", encodeURIComponent("../x.csv")]) {
      const r = await app.handle(new Request(`http://localhost/api/jobs/${job.id}/files/${name}`));
      expect(r.status).toBe(404);
    }
  });

  test("rejects unknown uploads and impossible targets", async () => {
    expect((await convert({ uploads: ["nope"], target: "csv", converter: "vcf" })).status).toBe(
      404,
    );
    const [ann] = (await (await upload(app, vcard("Di"))).json()) as Upload[];
    expect((await convert({ uploads: [ann!.id], target: "mp3", converter: "vcf" })).status).toBe(
      400,
    );
    expect((await convert({ uploads: [], target: "csv", converter: "vcf" })).status).toBe(422);
  });
});

describe("previews", () => {
  test("documents become PDF, images PNG, other files have none", () => {
    expect(previewPlan("a.docx")).toEqual({
      kind: "pdf",
      convertTo: "pdf",
      converter: "libreoffice",
    });
    expect(previewPlan("a.pptx")).toEqual({ kind: "pdf", convertTo: "pdf", converter: "oxidocs" });
    expect(previewPlan("a.azw3")).toEqual({ kind: "pdf", convertTo: "pdf", converter: "calibre" });
    expect(previewPlan("a.heic")).toEqual({ kind: "image", convertTo: "png", converter: "vips" });
    expect(previewPlan("a.cr2")?.converter).toBe("imagemagick");
    expect(previewPlan("notes.md")).toEqual({ kind: "html", tool: "pandoc" });
    expect(previewPlan("paper.tex")).toEqual({ kind: "pdf", tool: "latexmk" });
    expect(previewPlan("a.mp3")).toBeUndefined();
    expect(previewPlan("a.stl")).toBeUndefined();
  });

  const setup = () => {
    const dir = mkdtempSync(join(root, "preview-"));
    const calls: string[] = [];
    const fakeConvert: typeof handleConvert = async ({ inputPaths, outputDir, converterName }) => {
      calls.push(converterName!);
      mkdirSync(outputDir, { recursive: true });
      writeFileSync(join(outputDir, "doc.pdf"), "%PDF");
      await Bun.sleep(5);
      return [{ input: inputPaths[0]!, outputs: ["doc.pdf"], status: "Done" }];
    };
    const cache = new PreviewCache(join(dir, "previews"), 1, fakeConvert);
    const source = join(dir, "doc.docx");
    writeFileSync(source, "docx");
    return { dir, calls, cache, source };
  };

  test("converts once, shares a running conversion, and serves the result", async () => {
    const { calls, cache, source } = setup();
    const [a, b] = await Promise.all([
      cache.get(source, "doc.docx"),
      cache.get(source, "doc.docx"),
    ]);
    expect(a).toEqual(b);
    expect(calls).toEqual(["libreoffice"]);
    await cache.get(source, "doc.docx");
    expect(calls).toHaveLength(1);
    expect(cache.path(a.key)?.name).toBe("doc.pdf");
    expect(cache.path("../../etc")).toBeUndefined();
  });

  test("keeps only the newest previews", async () => {
    const { dir, cache, source } = setup();
    const first = await cache.get(source, "doc.docx");
    const other = join(dir, "other.docx");
    writeFileSync(other, "other");
    await cache.get(other, "other.docx");
    expect(cache.path(first.key)).toBeUndefined();
  });

  test("a failed conversion is an error for the user", async () => {
    const dir = mkdtempSync(join(root, "preview-fail-"));
    const cache = new PreviewCache(join(dir, "p"), 5, async ({ inputPaths }) => [
      { input: inputPaths[0]!, outputs: [], status: "Failed, check logs" },
    ]);
    writeFileSync(join(dir, "a.docx"), "x");
    await expect(cache.get(join(dir, "a.docx"), "a.docx")).rejects.toThrow(
      "Preview could not be made",
    );
  });

  test("the preview endpoint answers with the kind and where to get it", async () => {
    const { cache } = setup();
    const uploads = new UploadStore(join(root, "preview-uploads"));
    const app = new Elysia().use(filesApi({ uploads, previews: cache, jobs: new JobStore() }));
    const [doc] = (await (await upload(app, new File(["x"], "doc.docx"))).json()) as Upload[];
    const res = await app.handle(new Request(`http://localhost/api/uploads/${doc!.id}/preview`));
    const preview = (await res.json()) as { kind: string; url: string };
    expect(preview.kind).toBe("pdf");
    const file = await app.handle(new Request(`http://localhost${preview.url}`));
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(await file.text()).toBe("%PDF");
  });
});

describe("Markdown and LaTeX previews", () => {
  /** Fake pandoc/latexmk: records the call, then writes what the real tool would. */
  const setup = (behave: (command: string, args: string[]) => void | Promise<void>) => {
    const dir = mkdtempSync(join(root, "render-"));
    const calls: { command: string; args: string[]; cwd: string; env?: object }[] = [];
    const exec: Run = async (command, args, { cwd, env }) => {
      calls.push({ command, args, cwd, ...(env && { env }) });
      try {
        await behave(command, args);
        return { ok: true, stderr: "" };
      } catch (error) {
        return { ok: false, stderr: String(error) };
      }
    };
    const unused = async () => [];
    const cache = new PreviewCache(join(dir, "previews"), 10, unused, exec);
    return { dir, calls, cache };
  };
  const option = (args: string[], name: string) =>
    args.find((a) => a.startsWith(`--${name}=`) || a.startsWith(`-${name}=`))?.split("=")[1];

  test("Markdown becomes a standalone HTML page with MathML, made without file access", async () => {
    const { dir, calls, cache } = setup((_, args) => {
      writeFileSync(option(args, "output")!, "<html>ok</html>");
    });
    const source = join(dir, "notes.md");
    writeFileSync(source, "# Hi $x^2$");
    const preview = await cache.get(source, "notes.md");
    expect(preview.kind).toBe("html");
    const [call] = calls;
    expect(call?.command).toBe("pandoc");
    expect(call?.args).toContain("--sandbox");
    expect(call?.args).toContain("--standalone");
    expect(call?.args).toContain("--mathml");
    expect(call?.args.slice(-2)).toEqual(["--", source]);
    expect(await Bun.file(cache.path(preview.key)!.path).text()).toBe("<html>ok</html>");
  });

  test("a pandoc failure tells why", async () => {
    const { dir, cache } = setup(() => {
      throw new Error("pandoc: unexpected end of input");
    });
    writeFileSync(join(dir, "bad.md"), "x");
    await expect(cache.get(join(dir, "bad.md"), "bad.md")).rejects.toThrow(
      "Markdown could not be rendered: Error: pandoc: unexpected end of input",
    );
  });

  test("LaTeX compiles next to the file, without shell escape", async () => {
    const { dir, calls, cache } = setup((_, args) => {
      writeFileSync(join(option(args, "output-directory")!, "paper.pdf"), "%PDF");
    });
    const source = join(dir, "paper.tex");
    writeFileSync(source, "\\documentclass{article}");
    const preview = await cache.get(source, "paper.tex");
    expect(preview).toMatchObject({ kind: "pdf", name: "preview.pdf" });
    expect(calls[0]).toMatchObject({ command: "latexmk", cwd: dir });
    expect(calls[0]?.args).toContain("-latexoption=-no-shell-escape");
    expect(calls[0]?.args).toContain("-halt-on-error");
    expect(calls[0]?.env).toEqual({ max_print_line: "10000" });
    expect(await Bun.file(cache.path(preview.key)!.path).text()).toBe("%PDF");
  });

  test("a LaTeX body without \\documentclass is compiled inside a wrapper document", async () => {
    const { dir, calls, cache } = setup(async (_, args) => {
      const out = option(args, "output-directory")!;
      const main = args.at(-1)!;
      expect(main).toBe(join(out, "preview.tex"));
      const wrapper = await Bun.file(main).text();
      expect(wrapper).toContain("\\documentclass");
      expect(wrapper).toContain("\\providecommand{\\KeywordTok}");
      expect(wrapper).toContain(`\\input{"${join(out, "body.tex")}"}`);
      expect(await Bun.file(join(out, "body.tex")).text()).toBe("\\section{Hi}");
      writeFileSync(join(out, "body.pdf"), "x");
      writeFileSync(join(out, "preview.pdf"), "%PDF");
    });
    const source = join(dir, "100% #1.tex");
    writeFileSync(source, "\\section{Hi}");
    const preview = await cache.get(source, "100% #1.tex");
    expect(preview.kind).toBe("pdf");
    expect(calls).toHaveLength(1);
  });

  test("errors in a wrapped body name the user's file", async () => {
    const { dir, cache } = setup((_, args) => {
      writeFileSync(
        join(option(args, "output-directory")!, "preview.log"),
        "./body.tex:2: Undefined control sequence.\nl.2 \\oops\n",
      );
      throw new Error("exit 12");
    });
    writeFileSync(join(dir, "bab1.tex"), "Halo\n\\oops");
    await expect(cache.get(join(dir, "bab1.tex"), "bab1.tex")).rejects.toThrow(
      "LaTeX compilation failed:\nbab1.tex:2: Undefined control sequence.",
    );
  });

  test("a LaTeX error shows the lines from the log", async () => {
    const { dir, cache } = setup((_, args) => {
      writeFileSync(
        join(option(args, "output-directory")!, "paper.log"),
        "This is XeTeX\n./paper.tex:3: Undefined control sequence.\nl.3 \\foo\n",
      );
      throw new Error("exit 12");
    });
    writeFileSync(join(dir, "paper.tex"), "\\documentclass{article}");
    await expect(cache.get(join(dir, "paper.tex"), "paper.tex")).rejects.toThrow(
      "LaTeX compilation failed:\npaper.tex:3: Undefined control sequence.\nl.3 \\foo",
    );
  });
});

describe("latexErrors", () => {
  test("picks file:line errors and '!' errors with their context", () => {
    const log = [
      "(./doc.tex",
      "/work/upload/doc.tex:12: Missing $ inserted.",
      "<inserted text>",
      "l.12 a_b",
      "! Emergency stop.",
      "No pages of output.",
    ].join("\n");
    expect(latexErrors(log)).toBe("doc.tex:12: Missing $ inserted.\nl.12 a_b\n! Emergency stop.");
  });

  test("is empty for a clean log", () => {
    expect(latexErrors("This is XeTeX\nOutput written on doc.pdf")).toBe("");
  });
});

describe("parseRange", () => {
  test.each([
    [null, undefined],
    ["bytes=0-9", [0, 9]],
    ["bytes=5-", [5, 99]],
    ["bytes=-10", [90, 99]],
    ["bytes=90-500", [90, 99]],
    ["bytes=100-", "invalid"],
    ["bytes=-", "invalid"],
    ["bytes=0-1,5-6", undefined],
  ])("%p → %p", (header, expected) => {
    expect(parseRange(header, 100)).toEqual(expected as never);
  });
});
