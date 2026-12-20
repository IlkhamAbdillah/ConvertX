import { describe, expect, test } from "bun:test";

import { Elysia } from "elysia";
import { html } from "@elysiajs/html";

import { healthcheck } from "../../src/pages/healthcheck";
import { root } from "../../src/pages/root";

const app = new Elysia().use(html()).use(root).use(healthcheck);

describe("pages", () => {
  test("healthcheck answers without login", async () => {
    const res = await app.handle(new Request("http://localhost/healthcheck"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("root page is served without login", async () => {
    const res = await app.handle(new Request("http://localhost/"));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("ConvertX Personal");
    expect(body).toContain('src="/app.js"');
  });
});
