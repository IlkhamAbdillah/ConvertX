import { stat } from "node:fs/promises";

import { contentTypeFor, extensionOf } from "../categories";

/**
 * Serves a file for the preview panes without letting it act as a page of this site: the type comes
 * from our own list (never sniffed), text-like files (HTML too) are plain text, scripts never run
 * (CSP sandbox; PDF is the exception because Chromium refuses to show a sandboxed PDF), and every
 * other format is a download. Supports single byte ranges, so videos can seek.
 */
export async function serveFile(
  path: string,
  fileName: string,
  request: Request,
): Promise<Response> {
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) {
    return Response.json({ error: "File tidak ditemukan" }, { status: 404 });
  }

  const type = contentTypeFor(fileName);
  const headers = new Headers({
    "content-type": type ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
    "cache-control": "no-cache",
    "accept-ranges": "bytes",
  });
  if (extensionOf(fileName) !== "pdf") headers.set("content-security-policy", "sandbox");
  if (!type) {
    headers.set(
      "content-disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
  }

  const file = Bun.file(path);
  const size = info.size;
  // an empty file has no byte to point at: send it whole
  const range = size > 0 ? parseRange(request.headers.get("range"), size) : undefined;
  if (range === "invalid") {
    headers.set("content-range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  if (range) {
    const [start, end] = range;
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
    headers.set("content-length", String(end - start + 1));
    return new Response(file.slice(start, end + 1), { status: 206, headers });
  }
  headers.set("content-length", String(size));
  return new Response(file, { headers });
}

/** One "bytes=a-b" / "bytes=a-" / "bytes=-n" range, clamped to the file. */
export function parseRange(
  header: string | null,
  size: number,
): [number, number] | "invalid" | undefined {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return undefined;
  const [, a = "", b = ""] = match;
  if (a === "" && b === "") return "invalid";
  let start: number;
  let end: number;
  if (a === "") {
    start = Math.max(0, size - Number(b));
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return [start, end];
}
