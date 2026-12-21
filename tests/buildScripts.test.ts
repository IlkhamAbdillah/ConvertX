import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import pkg from "../package.json";

const scripts = pkg.scripts as Record<string, string>;

// the shared layout (components/base.tsx) loads the script for every page
const pageScripts = [
  ...new Set(
    ["../src/pages/", "../src/components/"].flatMap((folder) => {
      const dir = new URL(folder, import.meta.url);
      return readdirSync(dir)
        .filter((file) => file.endsWith(".tsx"))
        .flatMap((file) =>
          Array.from(
            readFileSync(new URL(file, dir), "utf8").matchAll(
              /<script src=\{?[`"][^`"]*?(\w+)\.js(?:\?[^`"]*)?[`"]/g,
            ),
            (match) => match[1]!,
          ),
        );
    }),
  ),
].sort();

describe("client bundles are generated (public/*.js is gitignored)", () => {
  test("finds the scripts that pages load", () => {
    expect(pageScripts).toEqual(["app"]);
  });

  test("build:client bundles every client script that a page loads", () => {
    for (const script of pageScripts) {
      expect(scripts["build:client"]).toContain(`public/${script}.ts`);
    }
  });

  test.each(["dev", "hot"])("%s builds the client scripts first", (name) => {
    expect(scripts[`pre${name}`]).toBe("bun run build:client");
  });

  test.each(["dev", "hot"])("%s rebuilds the client scripts when they change", (name) => {
    expect(scripts[name]).toContain("build:client --watch");
    expect(scripts[`${name}:server`]).toContain("src/index.tsx");
  });
});
