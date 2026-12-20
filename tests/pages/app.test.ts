import { describe, expect, test } from "bun:test";

import { html } from "@elysiajs/html";
import { Elysia } from "elysia";

import { CONVERT_OUTPUT_LABEL, DOWNLOAD_OUTPUT_LABEL } from "../../src/helpers/env";
import { healthcheck } from "../../src/pages/healthcheck";
import { root } from "../../src/pages/root";

const app = new Elysia().use(html()).use(root).use(healthcheck);

describe("pages", () => {
  test("healthcheck answers without login", async () => {
    const res = await app.handle(new Request("http://localhost/healthcheck"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("root page is served without login and loads the client", async () => {
    const res = await app.handle(new Request("http://localhost/"));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toMatch(/src="\/app\.js\?v=\w+"/);
  });

  test("root page has every element the client script looks up", async () => {
    const body = await (await app.handle(new Request("http://localhost/"))).text();
    const client = await Bun.file("public/app.ts").text();
    const ids = [...client.matchAll(/byId(?:<[^>]+>)?\("([^"$]+)"\)/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(10);
    for (const id of ids) {
      expect(body).toContain(`id="${id}"`);
    }
    for (const kind of ["convert", "download"]) {
      for (const id of [`tab-${kind}`, `panel-${kind}`, `${kind}-jobs`, `${kind}-jobs-empty`]) {
        expect(body).toContain(`id="${id}"`);
      }
    }
  });

  test("root page shows both output folders with copy buttons", async () => {
    const body = await (await app.handle(new Request("http://localhost/"))).text();
    expect(body).toContain(`data-copy="${CONVERT_OUTPUT_LABEL}"`);
    expect(body).toContain(`data-copy="${DOWNLOAD_OUTPUT_LABEL}"`);
  });

  test("root page offers every video quality", async () => {
    const body = await (await app.handle(new Request("http://localhost/"))).text();
    for (const quality of ["best", "2160", "1440", "1080", "720", "480", "360"]) {
      expect(body).toContain(`value="${quality}"`);
    }
  });
});
