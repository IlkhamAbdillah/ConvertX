// Shows a file in a pane: what the browser can open itself directly, the rest through a preview the
// server makes (PDF for documents, PNG for images, HTML for Markdown, compiled PDF for LaTeX).

import { nativePreview, renderedPreview } from "../src/categories";
import { api, errorText, h, icon, spinner } from "./dom";

export type PreviewSource = {
  name: string;
  /** The file itself (served by serveFile). */
  fileUrl: string;
  /** Endpoint that makes a server preview: answers { kind, url }. */
  previewUrl: string;
};

export type PreviewInfo = { width?: number; height?: number };

export type PreviewOptions = {
  onInfo?: (info: PreviewInfo) => void;
  /**
   * Where to put the "Tampilan | Kode" switch for Markdown, LaTeX and HTML (the pane's header).
   * Without it they are shown rendered, without a switch.
   */
  tools?: HTMLElement;
  /** Remembers the switch per pane: "source" or "result". */
  pane?: string;
};

type ServerPreview = { kind: "pdf" | "image" | "html"; url: string };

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
  options: PreviewOptions = {},
) {
  /** A show function that only works while nothing newer was started in the container. */
  const begin = () => {
    const token = String(++renderCount);
    container.dataset.previewToken = token;
    return (...nodes: Node[]) => {
      if (container.dataset.previewToken === token) container.replaceChildren(...nodes);
    };
  };
  const { onInfo } = options;

  const showSource = () => {
    const show = begin();
    show(loading("Memuat…"));
    void fetchText(source.fileUrl)
      .then(({ text, cut }) => show(codeView(text, cut)))
      .catch((error: unknown) => show(message("alert", errorText(error))));
  };

  const showServerPreview = (waiting: string) => {
    const show = begin();
    show(loading(waiting));
    void api<ServerPreview>(source.previewUrl)
      .then(async (preview) => {
        if (preview.kind === "html") {
          const res = await fetch(preview.url);
          show(htmlFrame(await res.text(), source.name));
        } else if (preview.kind === "pdf") {
          show(pdfFrame(preview.url, source.name));
        } else {
          show(imageView(preview.url, onInfo));
        }
      })
      .catch((error: unknown) =>
        show(
          renderedPreview(source.name)
            ? message("alert", errorText(error), "text-red-300")
            : message("lainnya", errorText(error)),
        ),
      );
  };

  const rendered = renderedPreview(source.name);
  const kind = nativePreview(source.name);
  if (rendered || kind === "html") {
    const showRendered = () => {
      if (rendered === "markdown") showServerPreview("Merender Markdown…");
      else if (rendered === "latex") showServerPreview("Mengompilasi LaTeX…");
      else {
        const show = begin();
        show(loading("Memuat…"));
        void fetchText(source.fileUrl)
          .then(({ text }) => show(htmlFrame(text, source.name)))
          .catch((error: unknown) => show(message("alert", errorText(error))));
      }
    };
    viewSwitch(options, rendered ?? "html", showRendered, showSource);
    return;
  }

  // a previous Markdown/HTML file may have left its switch in the header
  options.tools?.replaceChildren();
  const show = begin();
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
      showSource();
      return;
    default:
      showServerPreview("Menyiapkan pratinjau…");
  }
}

/**
 * "Tampilan | Kode": the rendered document or its source. The choice is remembered per pane and
 * format, so e.g. the middle pane can stay on the Markdown source while the right one renders it.
 */
function viewSwitch(
  { tools, pane = "" }: PreviewOptions,
  format: string,
  showRendered: () => void,
  showSource: () => void,
) {
  const storageKey = `preview-mode:${pane}:${format}`;
  let mode = tools && localStorage.getItem(storageKey) === "source" ? "source" : "rendered";
  const buttons = (["rendered", "source"] as const).map((value) =>
    h(
      "button",
      {
        class:
          "cursor-pointer rounded px-2 py-0.5 text-xs text-neutral-400 transition-colors hover:text-neutral-100 aria-pressed:bg-accent-600 aria-pressed:text-contrast",
        attrs: { type: "button", "data-mode": value },
        on: {
          click: () => {
            if (mode === value) return;
            mode = value;
            localStorage.setItem(storageKey, mode);
            draw();
          },
        },
      },
      value === "rendered" ? "Tampilan" : "Kode",
    ),
  );
  const group = h(
    "span",
    {
      class: "flex shrink-0 gap-0.5 rounded-md border border-neutral-800 bg-neutral-900 p-0.5",
      attrs: { role: "group", "aria-label": "Tampilan" },
    },
    ...buttons,
  );
  const draw = () => {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    if (mode === "rendered") showRendered();
    else showSource();
  };
  tools?.replaceChildren(group);
  draw();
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

/** Rendered HTML without scripts or access to this site (sandboxed srcdoc). */
function htmlFrame(text: string, name: string) {
  return h("iframe", {
    class: `${fill} size-full border-0 bg-white`,
    attrs: { sandbox: "", srcdoc: text, title: name },
  });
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
    text.includes("\n")
      ? h(
          "pre",
          {
            class:
              "max-h-[60%] w-full max-w-2xl overflow-auto rounded-lg bg-neutral-950/80 p-4 text-left font-mono text-xs leading-5 whitespace-pre-wrap",
          },
          text,
        )
      : h("p", { class: "max-w-sm break-words" }, text),
  );
}
