import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import type { ChildLike, SpawnFn } from "../../src/downloaders/ytdlp";

export type FakeRun = {
  /** Lines written to stdout. */
  stdout?: string[];
  /** Lines written to stderr. */
  stderr?: string[];
  /** Files created in the --paths folder before exiting. */
  files?: string[];
  /** Exit code; default 0. */
  code?: number;
  /** Emit an "error" event with this code instead of running (e.g. "ENOENT"). */
  spawnError?: string;
  /** Wait for kill() instead of exiting by itself. */
  waitForKill?: boolean;
};

/**
 * A SpawnFn that plays back scripted runs, one per call, and records the arguments it got. Lets the
 * tests drive the downloader without yt-dlp installed.
 */
export function fakeSpawn(...runs: FakeRun[]) {
  const calls: { cmd: string; args: string[] }[] = [];
  const spawn: SpawnFn = (cmd, args) => {
    calls.push({ cmd, args });
    const run = runs.shift() ?? {};
    const child = new EventEmitter() as EventEmitter & ChildLike;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let killed = false;
    Object.assign(child, {
      stdout,
      stderr,
      kill: () => {
        killed = true;
        stdout.end();
        stderr.end();
        setTimeout(() => child.emit("close", null), 0);
        return true;
      },
    });

    setTimeout(() => {
      if (run.spawnError) {
        child.emit("error", Object.assign(new Error(run.spawnError), { code: run.spawnError }));
        return;
      }
      for (const line of run.stdout ?? []) stdout.write(`${line}\n`);
      for (const line of run.stderr ?? []) stderr.write(`${line}\n`);
      const dir = args[args.indexOf("--paths") + 1];
      if (dir) {
        for (const name of run.files ?? []) writeFileSync(join(dir, name), "media");
      }
      if (run.waitForKill) return;
      stdout.end();
      stderr.end();
      setTimeout(() => {
        if (!killed) child.emit("close", run.code ?? 0);
      }, 5);
    }, 0);

    return child;
  };
  return { spawn, calls };
}
