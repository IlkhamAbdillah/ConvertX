import { describe, expect, test } from "bun:test";

import { html } from "@elysiajs/html";
import { Elysia } from "elysia";

import { CATEGORIES } from "../../src/categories";
import { CONVERT_OUTPUT_LABEL, DOWNLOAD_OUTPUT_LABEL } from "../../src/helpers/env";
import { download } from "../../src/pages/download";
import { healthcheck } from "../../src/pages/healthcheck";
import { root } from "../../src/pages/root";
import { workspace } from "../../src/pages/workspace";

const app = new Elysia().use(html()).use(root).use(workspace).use(download).use(healthcheck);

const page = async (path: string) => {
  const res = await app.handle(new Request(`http://localhost${path}`));
  expect(res.status).toBe(200);
  return res.text();
};

/** Ids that a client module looks up with byId("..."). */
const idsUsedBy = async (module: string) => {
  const source = await Bun.file(`public/${module}.ts`).text();
  return [...source.matchAll(/byId(?:<[^>]+>)?\("([^"$]+)"\)/g)].map((m) => m[1]!);
};

describe("pages", () => {
  test("healthcheck answers without login", async () => {
    const res = await app.handle(new Request("http://localhost/healthcheck"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test.each([
    ["/", "home"],
    ["/convert/document", "workspace"],
    ["/download", "download"],
  ])("%s loads the client and tells it which page it is", async (path, name) => {
    const body = await page(path);
    expect(body).toMatch(/src="\/app\.js\?v=\w+"/);
    expect(body).toContain(`data-page="${name}"`);
    expect(body).toContain('id="toasts"');
  });

  test.each([
    ["/", "home"],
    ["/convert/image", "workspace"],
    ["/download", "download"],
  ])("%s has every element its script looks up", async (path, module) => {
    const body = await page(path);
    const ids = await idsUsedBy(module);
    expect(ids.length).toBeGreaterThan(2);
    for (const id of ids) {
      expect(body).toContain(`id="${id}"`);
    }
  });

  test("home links to every category and to the download page", async () => {
    const body = await page("/");
    for (const category of CATEGORIES) {
      expect(body).toContain(`href="/convert/${category.id}"`);
      expect(body).toContain(`id="count-${category.id}"`);
    }
    expect(body).toContain('href="/download"');
  });

  test.each(CATEGORIES.map((c) => [c.id]))("workspace %s exists", async (id) => {
    const body = await page(`/convert/${id}`);
    expect(body).toContain(`data-category="${id}"`);
    expect(body).toContain(`data-copy="${CONVERT_OUTPUT_LABEL}"`);
  });

  test("the workspace file picker only offers the category's formats", async () => {
    const body = await page("/convert/audio");
    expect(body).toMatch(/accept="[^"]*\.mp3[^"]*"/);
    expect(body).not.toMatch(/accept="[^"]*\.docx[^"]*"/);
  });

  test("an unknown category goes back to the home page", async () => {
    const res = await app.handle(new Request("http://localhost/convert/nope"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
  });

  test("download page shows the output folder and offers every video quality", async () => {
    const body = await page("/download");
    expect(body).toContain(`data-copy="${DOWNLOAD_OUTPUT_LABEL}"`);
    for (const quality of ["best", "2160", "1440", "1080", "720", "480", "360"]) {
      expect(body).toContain(`value="${quality}"`);
    }
  });
});
