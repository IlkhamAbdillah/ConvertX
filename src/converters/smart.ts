import { execFile as execFileOriginal, type ExecFileOptions } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { ConverterError } from "./errors";

// AI vision for PDFs that are slides, diagrams, charts or screenshots. Runs the `pdf2md-smart`
// engine from ~/tools/pdf2md (engines/pdf2md-smart.py, a copy of it): pages that are mostly text
// go through MarkItDown, visual pages are sent as images to a vision model (Ollama on this PC, or
// Amazon Bedrock when the model is "bedrock:<id>"). The pages are then merged into one Markdown
// file, repeated headers/footers removed, and the result checked against the PDF's own text.

export const properties = {
  from: {
    document: ["pdf"],
  },
  to: {
    document: ["md"],
  },
};

export const smartSettings = () => ({
  /** Ollama model name, or "bedrock:<model id>" for Amazon Bedrock. */
  model: process.env.SMART_MODEL || "qwen3.5:9b",
  ollamaUrl: (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, ""),
  python: process.env.SMART_PYTHON || "/opt/pipx/venvs/markitdown/bin/python",
  script: process.env.SMART_ENGINE || path.resolve("engines/pdf2md-smart.py"),
  bedrockRegion: process.env.BEDROCK_REGION || "us-east-1",
  bedrockKeyFile: process.env.BEDROCK_API_KEY_FILE || "",
});

/** execFile with options; a parameter so tests can replace it. */
export type RunFn = (
  cmd: string,
  args: string[],
  options: ExecFileOptions,
  callback: (error: Error | null, stdout: string, stderr: string) => void,
) => unknown;

const runOriginal: RunFn = (cmd, args, options, callback) =>
  execFileOriginal(cmd, args, { ...options, encoding: "utf8" }, callback);

// a page is rendered to an image and described by the model: allow a long time and much output
const MAX_BUFFER = 64 * 1024 * 1024;

/** Fails with a message for the user when Ollama is not running or the model is missing. */
export async function checkOllama(url: string, model: string): Promise<void> {
  let names: string[];
  try {
    const response = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as { models?: { name?: string }[] };
    names = (body.models ?? []).map((m) => m.name ?? "");
  } catch (error) {
    console.error(`Ollama at ${url}:`, error);
    throw new ConverterError(`Ollama tidak bisa dihubungi di ${url}. Jalankan Ollama dulu.`);
  }
  const wanted = model.includes(":") ? model : `${model}:latest`;
  if (!names.includes(wanted)) {
    throw new ConverterError(
      `Model "${model}" belum ada di Ollama. Jalankan: ollama pull ${model}` +
        (names.length ? ` (terpasang: ${names.join(", ")})` : ""),
    );
  }
}

/** The Bedrock API key from $AWS_BEARER_TOKEN_BEDROCK or the file in $BEDROCK_API_KEY_FILE. */
export async function bedrockKey(keyFile: string): Promise<string> {
  const fromEnv = process.env.AWS_BEARER_TOKEN_BEDROCK?.trim();
  if (fromEnv) return fromEnv;
  if (keyFile) {
    const fromFile = (await readFile(keyFile, "utf8").catch(() => "")).trim();
    if (fromFile) return fromFile;
  }
  throw new ConverterError(
    "Tidak ada API key Bedrock: isi AWS_BEARER_TOKEN_BEDROCK atau mount file ke BEDROCK_API_KEY_FILE.",
  );
}

/**
 * A short note for the job from the engine's output: how many pages went through the vision
 * model, pages where it failed, and pages the validation flagged.
 */
export function summarize(stdout: string, stderr: string): string {
  const parts: string[] = [];
  const saved = stdout.match(/\((\d+) pages, (\d+) via vision/);
  if (saved) parts.push(`${saved[2]} dari ${saved[1]} halaman lewat vision`);

  const failed = [...stderr.matchAll(/vision failed on p(\d+)/g)].map((m) => m[1]);
  if (failed.length) parts.push(`vision gagal (pakai teks) di hlm ${failed.join(", ")}`);

  const flagged = [...stdout.matchAll(/^- p(\d+) \[/gm)].map((m) => m[1]);
  if (flagged.length) parts.push(`cek ulang hlm ${flagged.join(", ")}`);

  return parts.join("; ");
}

export async function convert(
  filePath: string,
  fileType: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  run: RunFn = runOriginal,
): Promise<string> {
  const s = smartSettings();
  const bedrock = s.model.startsWith("bedrock:");

  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONUNBUFFERED: "1" };
  if (bedrock) {
    // env, never the command line (that is logged)
    env.AWS_BEARER_TOKEN_BEDROCK = await bedrockKey(s.bedrockKeyFile);
  } else {
    await checkOllama(s.ollamaUrl, s.model);
  }

  // The engine caches pages and keeps a validation report under $HOME: give it a home inside the
  // job's folder, which is removed afterwards, so nothing piles up in the container.
  const home = `${targetPath}.smart-home`;
  await mkdir(home, { recursive: true });
  env.HOME = home;

  const args = [s.script, filePath, targetPath, "--model", s.model];
  args.push(...(bedrock ? ["--region", s.bedrockRegion] : ["--base-url", `${s.ollamaUrl}/v1`]));

  try {
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>(
      (resolve, reject) => {
        run(s.python, args, { env, maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
          if (stdout) console.log(`stdout: ${stdout}`);
          if (stderr) console.error(`stderr: ${stderr}`);
          if (error) {
            reject(`error: ${error}`);
            return;
          }
          resolve({ stdout, stderr });
        });
      },
    );
    const note = summarize(stdout, stderr);
    return note ? `Done: ${note}` : "Done";
  } finally {
    await rm(home, { recursive: true, force: true });
    // the engine writes its validation report next to the output
    await rm(targetPath.replace(/\.md$/, "") + ".validation.txt", { force: true });
  }
}
