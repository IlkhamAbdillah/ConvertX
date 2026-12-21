import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { ExecFileOptions } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ConverterError } from "../../src/converters/errors";
import {
  bedrockKey,
  checkOllama,
  convert,
  properties,
  smartSettings,
  summarize,
  type RunFn,
} from "../../src/converters/smart";
import { captureConsole } from "./helpers/converters";

const root = mkdtempSync(join(tmpdir(), "convertx-smart-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const ENV = [
  "SMART_MODEL",
  "OLLAMA_URL",
  "SMART_PYTHON",
  "SMART_ENGINE",
  "BEDROCK_REGION",
  "BEDROCK_API_KEY_FILE",
  "AWS_BEARER_TOKEN_BEDROCK",
];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

let n = 0;
let dir: string;
let output: ReturnType<typeof captureConsole>;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">> | undefined;

beforeEach(() => {
  dir = join(root, `case-${n++}`);
  mkdirSync(dir, { recursive: true });
  output = captureConsole();
  for (const k of ENV) delete process.env[k];
});

afterEach(() => {
  output.restore();
  fetchSpy?.mockRestore();
  fetchSpy = undefined;
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** Ollama answering /api/tags with these models. */
function ollamaWith(...models: string[]) {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () =>
    Response.json({ models: models.map((name) => ({ name })) })) as unknown as typeof fetch);
  return fetchSpy;
}

function ollamaDown() {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch);
}

type Call = { cmd: string; args: string[]; options: ExecFileOptions };

/** Plays pdf2md-smart: writes the Markdown, a validation report and a cache under $HOME. */
function fakeEngine({
  stdout = "Saved: x  (3 pages, 1 via vision, 9s)\nValidation: 0 of 3 pages flagged\n",
  stderr = "[1/3] p1 text\n",
  fail = false,
} = {}) {
  const calls: Call[] = [];
  const run: RunFn = (cmd, args, options, callback) => {
    calls.push({ cmd, args, options });
    if (fail) {
      callback(new Error("Command failed"), "", "Traceback ...");
      return;
    }
    const out = args[2]!;
    writeFileSync(out, "## Slide 1\n");
    writeFileSync(out.replace(/\.md$/, ".validation.txt"), "Validation: ...");
    const home = options.env!.HOME!;
    mkdirSync(join(home, ".cache"), { recursive: true });
    writeFileSync(join(home, ".cache", "p1.md"), "cached");
    callback(null, stdout, stderr);
  };
  return { run, calls };
}

describe("properties and settings", () => {
  test("reads PDFs and writes Markdown", () => {
    expect(properties).toEqual({ from: { document: ["pdf"] }, to: { document: ["md"] } });
  });

  test("defaults: local Ollama with qwen3.5:9b, Python of the MarkItDown venv", () => {
    expect(smartSettings()).toEqual({
      model: "qwen3.5:9b",
      ollamaUrl: "http://127.0.0.1:11434",
      python: "/opt/pipx/venvs/markitdown/bin/python",
      script: join(process.cwd(), "engines/pdf2md-smart.py"),
      bedrockRegion: "us-east-1",
      bedrockKeyFile: "",
    });
  });

  test("the vendored engine is there", () => {
    expect(existsSync(smartSettings().script)).toBe(true);
  });

  test("drops a trailing slash from OLLAMA_URL", () => {
    process.env.OLLAMA_URL = "http://localhost:11434/";
    expect(smartSettings().ollamaUrl).toBe("http://localhost:11434");
  });
});

describe("checkOllama", () => {
  test("passes when the model is installed", async () => {
    const spy = ollamaWith("llava:latest", "qwen3.5:9b");
    await checkOllama("http://o:11434", "qwen3.5:9b");
    expect(String(spy.mock.calls[0]?.[0])).toBe("http://o:11434/api/tags");
  });

  test("a model without a tag means :latest", async () => {
    ollamaWith("llava:latest");
    await checkOllama("http://o:11434", "llava");
  });

  test("tells the user to start Ollama when it cannot be reached", async () => {
    ollamaDown();
    const error = await checkOllama("http://o:11434", "qwen3.5:9b").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConverterError);
    expect((error as Error).message).toBe(
      "Ollama tidak bisa dihubungi di http://o:11434. Jalankan Ollama dulu.",
    );
  });

  test("tells the user to pull a missing model, listing what is installed", async () => {
    ollamaWith("llava:latest");
    expect(checkOllama("http://o:11434", "qwen3.5:9b")).rejects.toThrow(
      'Model "qwen3.5:9b" belum ada di Ollama. Jalankan: ollama pull qwen3.5:9b (terpasang: llava:latest)',
    );
  });
});

describe("bedrockKey", () => {
  test("from the environment", async () => {
    process.env.AWS_BEARER_TOKEN_BEDROCK = " key-env \n";
    expect(await bedrockKey("")).toBe("key-env");
  });

  test("from the key file", async () => {
    const file = join(dir, "key");
    writeFileSync(file, "key-file\n");
    expect(await bedrockKey(file)).toBe("key-file");
  });

  test("fails with a message when there is none", async () => {
    expect(bedrockKey(join(dir, "missing"))).rejects.toBeInstanceOf(ConverterError);
  });
});

describe("summarize", () => {
  test("pages via vision, vision failures and flagged pages", () => {
    const stdout = [
      "Saved: /w/a.md  (12 pages, 5 via vision, 80s)",
      "Validation: 2 of 12 pages flagged",
      "- p3 [vision]: unclosed code fence",
      "- p10 [text]: 9/20 words from the PDF text are missing: a, b",
      "Report: /w/a.validation.txt",
    ].join("\n");
    const stderr = "[1/12] p1 text\n  vision failed on p4 (timeout); falling back to text\n";
    expect(summarize(stdout, stderr)).toBe(
      "5 dari 12 halaman lewat vision; vision gagal (pakai teks) di hlm 4; cek ulang hlm 3, 10",
    );
  });

  test("empty when the engine said nothing useful", () => {
    expect(summarize("", "")).toBe("");
  });
});

describe("convert with Ollama", () => {
  test("runs the engine and cleans up everything but the Markdown", async () => {
    ollamaWith("qwen3.5:9b");
    const { run, calls } = fakeEngine();
    const target = join(dir, "slides.md");

    expect(await convert("in/slides.pdf", "pdf", "markdown", target, undefined, run)).toBe(
      "Done: 1 dari 3 halaman lewat vision",
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.cmd).toBe("/opt/pipx/venvs/markitdown/bin/python");
    expect(calls[0]!.args).toEqual([
      smartSettings().script,
      "in/slides.pdf",
      target,
      "--model",
      "qwen3.5:9b",
      "--base-url",
      "http://127.0.0.1:11434/v1",
    ]);
    expect(calls[0]!.options.env?.HOME).toBe(`${target}.smart-home`);
    expect(calls[0]!.options.env?.AWS_BEARER_TOKEN_BEDROCK).toBeUndefined();
    expect(readdirSync(dir)).toEqual(["slides.md"]);
  });

  test("uses SMART_MODEL and OLLAMA_URL", async () => {
    process.env.SMART_MODEL = "qwen3-vl:8b";
    process.env.OLLAMA_URL = "http://gpu:11434";
    const spy = ollamaWith("qwen3-vl:8b");
    const { run, calls } = fakeEngine();

    await convert("in/a.pdf", "pdf", "markdown", join(dir, "a.md"), undefined, run);

    expect(String(spy.mock.calls[0]?.[0])).toBe("http://gpu:11434/api/tags");
    expect(calls[0]!.args.slice(3)).toEqual([
      "--model",
      "qwen3-vl:8b",
      "--base-url",
      "http://gpu:11434/v1",
    ]);
  });

  test("does not start the engine when Ollama is down", async () => {
    ollamaDown();
    const { run, calls } = fakeEngine();

    expect(
      convert("in/a.pdf", "pdf", "markdown", join(dir, "a.md"), undefined, run),
    ).rejects.toBeInstanceOf(ConverterError);
    await Bun.sleep(0);
    expect(calls).toHaveLength(0);
  });

  test("rejects and cleans up when the engine fails", async () => {
    ollamaWith("qwen3.5:9b");
    const { run } = fakeEngine({ fail: true });

    await expect(
      convert("in/a.pdf", "pdf", "markdown", join(dir, "a.md"), undefined, run),
    ).rejects.toMatch(/^error: Error: Command failed/);
    expect(output.errors).toContain("stderr: Traceback ...");
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("convert with Bedrock", () => {
  test("passes the key in the environment, never as an argument, and skips Ollama", async () => {
    process.env.SMART_MODEL = "bedrock:apac.amazon.nova-pro-v1:0";
    process.env.BEDROCK_REGION = "ap-southeast-1";
    process.env.BEDROCK_API_KEY_FILE = join(dir, "key");
    writeFileSync(join(dir, "key"), "secret-key\n");
    const spy = ollamaWith();
    const { run, calls } = fakeEngine();

    await convert("in/a.pdf", "pdf", "markdown", join(dir, "a.md"), undefined, run);

    expect(spy).not.toHaveBeenCalled();
    expect(calls[0]!.args.slice(3)).toEqual([
      "--model",
      "bedrock:apac.amazon.nova-pro-v1:0",
      "--region",
      "ap-southeast-1",
    ]);
    expect(calls[0]!.options.env?.AWS_BEARER_TOKEN_BEDROCK).toBe("secret-key");
    expect(calls[0]!.args.join(" ")).not.toContain("secret-key");
  });
});
