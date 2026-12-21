// DOM helpers shared by the page scripts.

import { type IconName, iconSvg } from "../src/icons";

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

type Child = Node | string | null | undefined | false;

/** Creates an element. Text always goes in as text nodes, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: {
    class?: string;
    attrs?: Record<string, string>;
    on?: Record<string, EventListener>;
  } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const [k, v] of Object.entries(props.on ?? {})) el.addEventListener(k, v);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return el;
}

/** An icon from src/icons.ts (constant markup). */
export function icon(name: IconName, className = "size-4"): SVGElement {
  const template = document.createElement("template");
  template.innerHTML = iconSvg(name, className);
  return template.content.firstElementChild as SVGElement;
}

export const spinner = (className = "size-4") => icon("spinner", `${className} animate-spin`);

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return body;
}

export const postJson = <T>(path: string, body: unknown) =>
  api<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function toast(
  message: string,
  kind: "info" | "error" = "info",
  link?: { href: string; label: string },
) {
  const el = h(
    "div",
    {
      class: `pointer-events-auto flex items-center gap-3 rounded-lg border-l-4 px-4 py-3 text-sm shadow-xl shadow-black/30 ${
        kind === "error"
          ? "border-red-500 bg-red-950/95 text-red-100"
          : "border-accent-500 bg-neutral-800/95 text-neutral-100"
      }`,
    },
    h("span", { class: "min-w-0 flex-1 break-words" }, message),
    link &&
      h(
        "a",
        {
          class: "shrink-0 font-medium text-accent-300 hover:underline",
          attrs: { href: link.href },
        },
        link.label,
      ),
  );
  byId("toasts").append(el);
  setTimeout(() => el.remove(), kind === "error" ? 8000 : 4000);
}

/** Buttons with data-copy="<text>" copy that text. */
export function initCopyButtons() {
  document.addEventListener("click", async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>("[data-copy]");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copy ?? "");
      toast("Path disalin");
    } catch {
      toast("Gagal menyalin", "error");
    }
  });
}

/** Workspace upload, as the server returns it (src/uploads.ts). */
export type Upload = {
  id: string;
  name: string;
  size: number;
  category: string;
  createdAt: string;
};

/** Uploads files to the workspace store; onProgress gets 0-100. */
export function uploadFiles(files: File[], onProgress: (percent: number) => void) {
  return new Promise<Upload[]>((resolve, reject) => {
    const form = new FormData();
    for (const file of files) form.append("files", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.responseType = "json";
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as Upload[]);
      else
        reject(
          new Error((xhr.response as { error?: string } | null)?.error ?? `HTTP ${xhr.status}`),
        );
    });
    xhr.addEventListener("error", () => reject(new Error("Gagal mengunggah")));
    xhr.send(form);
  });
}

/** Calls onFiles with the files dropped anywhere on the page; toggles `over` while dragging. */
export function onPageDrop(onFiles: (files: File[]) => void, over: (active: boolean) => void) {
  let depth = 0;
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth++;
    over(true);
  });
  window.addEventListener("dragover", (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  window.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) over(false);
  });
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    depth = 0;
    over(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) onFiles(files);
  });
}
