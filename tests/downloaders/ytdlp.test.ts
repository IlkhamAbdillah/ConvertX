import { describe, expect, test } from "bun:test";

import {
  buildArgs,
  cleanErrorMessage,
  getVersion,
  type OutputEvent,
  parseOutputLine,
  runDownload,
  update,
  validateUrl,
} from "../../src/downloaders/ytdlp";
import { fakeSpawn } from "./fakeSpawn";

const progressLine = (done: string, total: string, estimate: string, title: string) =>
  `CXPROG|${done}|${total}|${estimate}|${title}`;

describe("validateUrl", () => {
  test.each([
    ["https://www.youtube.com/watch?v=abc", "https://www.youtube.com/watch?v=abc"],
    ["  http://example.com/video  ", "http://example.com/video"],
  ])("accepts %p", (input, url) => {
    expect(validateUrl(input)).toEqual({ url });
  });

  test.each([
    ["", "URL is empty"],
    ["not a url", "URL must not contain spaces"],
    ["example.com/video", "Not a valid URL"],
    ["file:///etc/passwd", "Only http:// and https:// URLs are allowed"],
    ["ftp://example.com/a.mp4", "Only http:// and https:// URLs are allowed"],
    ["--exec=rm", "Not a valid URL"],
    [`https://example.com/${"a".repeat(2100)}`, "URL is too long"],
  ])("rejects %p", (input, error) => {
    expect(validateUrl(input)).toEqual({ error });
  });
});

describe("buildArgs", () => {
  const url = "https://example.com/v";

  test("puts the URL last, after --", () => {
    const args = buildArgs(url, "mp3", "best", "/work");
    expect(args.slice(-2)).toEqual(["--", url]);
  });

  test("writes into the work folder with Windows-safe names and never overwrites", () => {
    const args = buildArgs(url, "mp4", "best", "/work/dl-1");
    expect(args[args.indexOf("--paths") + 1]).toBe("/work/dl-1");
    expect(args).toContain("--windows-filenames");
    expect(args).toContain("--no-overwrites");
    expect(args).toContain("--no-playlist");
  });

  test("mp3 extracts the best audio as mp3 with cover art", () => {
    const args = buildArgs(url, "mp3", "720", "/work");
    expect(args).toContain("--extract-audio");
    expect(args[args.indexOf("--audio-format") + 1]).toBe("mp3");
    expect(args).toContain("--embed-thumbnail");
    expect(args).not.toContain("--format");
  });

  test("mp4 best has no height limit", () => {
    const args = buildArgs(url, "mp4", "best", "/work");
    expect(args[args.indexOf("--format") + 1]).toBe("bv*+ba/b");
    expect(args[args.indexOf("--merge-output-format") + 1]).toBe("mp4");
  });

  test("mp4 with a quality limits the height and falls back to the best available", () => {
    const args = buildArgs(url, "mp4", "720", "/work");
    expect(args[args.indexOf("--format") + 1]).toBe("bv*[height<=720]+ba/b[height<=720]/bv*+ba/b");
  });
});

describe("parseOutputLine", () => {
  test("reads progress from downloaded and total bytes", () => {
    expect(parseOutputLine(progressLine("50", "200", "NA", "My Video"))).toEqual({
      type: "progress",
      percent: 25,
      title: "My Video",
    });
  });

  test("falls back to the estimated size", () => {
    expect(parseOutputLine(progressLine("100", "NA", "400.0", "T"))).toMatchObject({
      percent: 25,
    });
  });

  test("leaves out what is unknown", () => {
    expect(parseOutputLine(progressLine("10", "NA", "NA", "NA"))).toEqual({ type: "progress" });
  });

  test("keeps | inside titles", () => {
    expect(parseOutputLine(progressLine("1", "1", "NA", "A | B"))).toMatchObject({
      title: "A | B",
    });
  });

  test("caps the percentage at 100", () => {
    expect(parseOutputLine(progressLine("300", "200", "NA", "T"))).toMatchObject({
      percent: 100,
    });
  });

  test("recognizes post-processing and errors", () => {
    expect(parseOutputLine("CXPOST|FFmpegExtractAudio")).toEqual({ type: "processing" });
    expect(parseOutputLine("ERROR: [youtube] abc123: Private video")).toEqual({
      type: "error",
      message: "Private video",
    });
  });

  test("ignores other lines", () => {
    expect(parseOutputLine("[youtube] Extracting URL")).toBeUndefined();
    expect(parseOutputLine("")).toBeUndefined();
  });
});

describe("cleanErrorMessage", () => {
  test.each([
    ["ERROR: Unsupported URL: https://x.y/", "Unsupported URL: https://x.y/"],
    ["ERROR: [youtube] dQw4w9WgXcQ: Video unavailable", "Video unavailable"],
    ["ERROR: [generic] x: Something broke; please report this issue on GitHub", "Something broke"],
  ])("%p → %p", (line, expected) => {
    expect(cleanErrorMessage(line)).toBe(expected);
  });
});

describe("runDownload", () => {
  const start = (spawn: ReturnType<typeof fakeSpawn>["spawn"]) => {
    const events: OutputEvent[] = [];
    const handle = runDownload({
      url: "https://example.com/v",
      format: "mp3",
      quality: "best",
      workDir: "/nowhere",
      onEvent: (e) => events.push(e),
      spawn,
    });
    return { handle, events };
  };

  test("reports progress events and succeeds on exit code 0", async () => {
    const { spawn, calls } = fakeSpawn({
      stdout: ["[youtube] x", progressLine("1", "2", "NA", "T"), "CXPOST|FFmpegExtractAudio"],
    });
    const { handle, events } = start(spawn);

    expect(await handle.done).toEqual({ ok: true });
    expect(events).toEqual([{ type: "progress", percent: 50, title: "T" }, { type: "processing" }]);
    expect(calls[0]?.cmd).toBe("yt-dlp");
  });

  test("reads progress written to stderr too", async () => {
    const { spawn } = fakeSpawn({ stderr: [progressLine("1", "4", "NA", "T")] });
    const { handle, events } = start(spawn);
    await handle.done;
    expect(events).toEqual([{ type: "progress", percent: 25, title: "T" }]);
  });

  test("fails with the last ERROR line", async () => {
    const { spawn } = fakeSpawn({
      stderr: ["WARNING: something", "ERROR: [youtube] abc: Private video"],
      code: 1,
    });
    expect(await start(spawn).handle.done).toEqual({ ok: false, error: "Private video" });
  });

  test("fails with the last stderr line when there is no ERROR line", async () => {
    const { spawn } = fakeSpawn({ stderr: ["Traceback ...", "KeyError: 'x'"], code: 1 });
    expect(await start(spawn).handle.done).toEqual({ ok: false, error: "KeyError: 'x'" });
  });

  test("fails with the exit code when yt-dlp prints nothing", async () => {
    const { spawn } = fakeSpawn({ code: 2 });
    expect(await start(spawn).handle.done).toEqual({
      ok: false,
      error: "yt-dlp exited with code 2",
    });
  });

  test("says so when yt-dlp is not installed", async () => {
    const { spawn } = fakeSpawn({ spawnError: "ENOENT" });
    expect(await start(spawn).handle.done).toEqual({
      ok: false,
      error: "yt-dlp is not installed",
    });
  });

  test("cancel stops the download", async () => {
    const { spawn } = fakeSpawn({ waitForKill: true });
    const { handle } = start(spawn);
    await Bun.sleep(5);
    handle.cancel();
    expect(await handle.done).toEqual({ ok: false, error: "Cancelled" });
  });
});

describe("getVersion and update", () => {
  test("getVersion reads the first line", async () => {
    const { spawn, calls } = fakeSpawn({ stdout: ["2026.12.01"] });
    expect(await getVersion(spawn)).toBe("2026.12.01");
    expect(calls[0]?.args).toEqual(["--version"]);
  });

  test("getVersion is undefined when yt-dlp is missing", async () => {
    expect(await getVersion(fakeSpawn({ spawnError: "ENOENT" }).spawn)).toBeUndefined();
  });

  test("update reports the versions before and after", async () => {
    const { spawn, calls } = fakeSpawn(
      { stdout: ["2026.10.01"] },
      { stdout: ["Updated yt-dlp to stable@2026.12.01"] },
      { stdout: ["2026.12.01"] },
    );

    expect(await update("stable", spawn)).toEqual({
      ok: true,
      before: "2026.10.01",
      after: "2026.12.01",
      output: "Updated yt-dlp to stable@2026.12.01",
    });
    expect(calls[1]?.args).toEqual(["--update-to", "stable"]);
  });

  test("update fails with yt-dlp's explanation", async () => {
    const { spawn } = fakeSpawn(
      { stdout: ["2026.10.01"] },
      { stderr: ["ERROR: You installed yt-dlp with pip"], code: 1 },
      { stdout: ["2026.10.01"] },
    );

    expect(await update("nightly", spawn)).toEqual({
      ok: false,
      before: "2026.10.01",
      after: "2026.10.01",
      output: "ERROR: You installed yt-dlp with pip",
    });
  });

  test("concurrent updates share one run", async () => {
    const { spawn, calls } = fakeSpawn({ stdout: ["1"] }, {}, { stdout: ["2"] });
    const [a, b] = await Promise.all([update("stable", spawn), update("stable", spawn)]);
    expect(a).toEqual(b);
    expect(calls).toHaveLength(3);
  });
});
