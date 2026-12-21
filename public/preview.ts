// Shows a file in a pane: what the browser can open itself directly, the rest through a preview the
// server makes (PDF for documents, PNG for images).

import { nativePreview } from "../src/categories";
import { api, errorText, h, icon, spinner } from "./dom";

export type PreviewSource = {
  name: string;
  /** The file itself (served by serveFile). */
  fileUrl: string;
  /** Endpoint that makes a server preview: answers { kind, url }. */
  previewUrl: string;
};

export type PreviewInfo = { width?: number; height?: number };

/** At most this much of a text file is shown. */
const TEXT_LIMIT = 512 * 1024;

let renderCount = 0;

/**
 * Replaces the container's content with a preview of the file. A newer call for the same container
 * wins: results of slower, older calls are dropped.
 */
export function renderPreview(
  container: HTMLElement,
  source: PreviewSource,
  onInfo?: (info: PreviewInfo) => void,
) {
  const token = String(++renderCount);
  container.dataset.previewToken = token;
  const current = () => container.dataset.previewToken === token;
  const show = (...nodes: Node[]) => {
    if (current()) container.replaceChildren(...nodes);
  };

  const kind = nativePreview(source.name);
  switch (kind) {
    case "pdf":
      show(pdfFrame(source.fileUrl, source.name));
      return;
    case "image":
      show(imageView(source.fileUrl, onInfo));
      return;
    case "audio":
      show(audioView(source.fileUrl, source.name));
      return;
    case "video":
      show(videoView(source.fileUrl));
      return;
    case "text":
    case "html":
      show(loading("Memuat…"));
      void fetchText(source.fileUrl)
        .then(({ text, cut }) => show(kind === "html" ? htmlView(text, cut) : codeView(text, cut)))
        .catch((error: unknown) => show(message("alert", errorText(error))));
      return;
    default:
      show(loading("Menyiapkan pratinjau…"));
      void api<{ kind: "pdf" | "image"; url: string }>(source.previewUrl)
        .then((preview) =>
          show(
            preview.kind === "pdf"
              ? pdfFrame(preview.url, source.name)
              : imageView(preview.url, onInfo),
          ),
        )
        .catch((error: unknown) => show(message("lainnya", errorText(error))));
  }
}

const fill = "absolute inset-0";

function pdfFrame(url: string, name: string) {
  return h("iframe", {
    class: `${fill} size-full border-0 bg-neutral-800`,
    attrs: { src: `${url}#navpanes=0&view=FitH`, title: name },
  });
}

function imageView(url: string, onInfo?: (info: PreviewInfo) => void) {
  const img = h("img", {
    class: "max-h-full max-w-full object-contain shadow-2xl shadow-black/40",
    attrs: { src: url, alt: "" },
  });
  img.addEventListener("load", () => {
    const { naturalWidth: width, naturalHeight: height } = img;
    // icons and pixel art: show them bigger, with sharp pixels
    if (width > 0 && width < 128 && height < 128) {
      img.style.width = `${Math.min(width * 8, 256)}px`;
      img.style.imageRendering = "pixelated";
    }
    onInfo?.({ width, height });
  });
  img.addEventListener("error", () =>
    img.replaceWith(message("gambar", "Browser tidak bisa menampilkan gambar ini")),
  );
  return h("div", { class: `${fill} checkerboard flex items-center justify-center p-6` }, img);
}

function audioView(url: string, name: string) {
  return h(
    "div",
    { class: `${fill} flex flex-col items-center justify-center gap-6 p-6` },
    h(
      "span",
      {
        class:
          "flex size-28 items-center justify-center rounded-3xl bg-linear-to-br from-accent-500/30 to-indigo-500/20 text-accent-300 shadow-xl shadow-accent-600/10",
      },
      icon("audio", "size-12"),
    ),
    h("p", { class: "max-w-full truncate text-neutral-200" }, name),
    h("audio", {
      class: "w-full max-w-md",
      attrs: { src: url, controls: "", preload: "metadata" },
    }),
  );
}

function videoView(url: string) {
  const video = h("video", {
    class: "max-h-full max-w-full",
    attrs: { src: url, controls: "", preload: "metadata" },
  });
  video.addEventListener("error", () =>
    video.replaceWith(message("video", "Browser tidak bisa memutar video ini")),
  );
  return h("div", { class: `${fill} flex items-center justify-center bg-black` }, video);
}

async function fetchText(url: string) {
  const res = await fetch(url, { headers: { range: `bytes=0-${TEXT_LIMIT - 1}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-range")?.split("/")[1] ?? 0);
  return { text: await res.text(), cut: total > TEXT_LIMIT };
}

/** Editor-like view with line numbers. */
function codeView(text: string, cut: boolean) {
  const lines = text.split("\n");
  const numbers = lines.map((_, i) => String(i + 1)).join("\n");
  return h(
    "div",
    {
      class: `${fill} scrollbar-thin scrollbar-thumb-neutral-700 scrollbar-track-transparent overflow-auto bg-neutral-950/60 font-mono text-[13px] leading-6`,
    },
    h(
      "div",
      { class: "flex min-w-max" },
      h(
        "pre",
        {
          class:
            "sticky left-0 shrink-0 border-r border-neutral-800 bg-neutral-950 px-3 py-3 text-right text-neutral-600 select-none",
        },
        numbers,
      ),
      h("pre", { class: "px-4 py-3 text-neutral-200" }, text),
    ),
    cut &&
      h("p", { class: "px-4 pb-4 text-xs text-amber-300" }, "… (dipotong, file terlalu besar)"),
  );
}

/** Rendered HTML without scripts (sandboxed srcdoc), with a switch to the source. */
function htmlView(text: string, cut: boolean) {
  const frame = h("iframe", {
    class: "size-full border-0 bg-white",
    attrs: { sandbox: "", srcdoc: text, title: "HTML" },
  });
  const body = h("div", { class: `${fill}` }, frame);
  let showingCode = false;
  const toggle = h(
    "button",
    {
      class:
        "absolute top-3 right-3 z-10 cursor-pointer rounded-md bg-neutral-900/90 px-2.5 py-1 text-xs text-neutral-200 shadow-lg hover:bg-accent-600 hover:text-contrast",
      attrs: { type: "button" },
      on: {
        click: () => {
          showingCode = !showingCode;
          body.replaceChildren(showingCode ? codeView(text, cut) : frame);
          toggle.textContent = showingCode ? "Tampilan" : "Kode";
        },
      },
    },
    "Kode",
  );
  return h("div", { class: fill }, body, toggle);
}

export function loading(text: string) {
  return h(
    "div",
    { class: `${fill} flex flex-col items-center justify-center gap-3 text-sm text-neutral-400` },
    spinner("size-6 text-accent-400"),
    text,
  );
}

export function message(name: Parameters<typeof icon>[0], text: string, tone = "text-neutral-400") {
  return h(
    "div",
    {
      class: `${fill} flex flex-col items-center justify-center gap-3 p-6 text-center text-sm ${tone}`,
    },
    h(
      "span",
      { class: "flex size-14 items-center justify-center rounded-2xl bg-neutral-800/70" },
      icon(name, "size-6"),
    ),
    h("p", { class: "max-w-sm break-words" }, text),
  );
}
